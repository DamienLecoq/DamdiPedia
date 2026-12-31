import { describe, expect, it } from 'vitest';
import type { SkillLink, SkillSummary } from '../src/data/repo';
import {
  currentSkill,
  isLinear,
  pathSections,
  skillPath,
  skillTally,
  skillTree,
  TREE_GAP_Y,
} from '../src/skills/graph';

let clock = 0;

function skill(id: string, extra: Partial<SkillSummary> = {}): SkillSummary {
  clock += 1;
  return {
    id,
    title: id,
    fields: {},
    level: 0,
    level_set_at: null,
    space_ids: ['jp'],
    items_done: 0,
    items_total: 0,
    evidence_count: 0,
    last_worked_at: null,
    created_at: `2026-12-16T10:00:${String(clock).padStart(2, '0')}Z`,
    updated_at: '2026-12-16T10:00:00Z',
    ...extra,
  };
}

function link(from: string, kind: string, to: string): SkillLink {
  return { id: `${from}-${kind}-${to}`, from_id: from, to_id: to, kind };
}

const names = (steps: ReturnType<typeof skillPath>) =>
  steps.map((step) => (step.kind === 'unit' ? `[${step.skill.id}]` : step.skill.id));

describe('the path of a space', () => {
  it('follows the prerequisites, the first created first otherwise', () => {
    const skills = [skill('Kanji'), skill('Bases'), skill('Kana')];
    expect(names(skillPath(skills, []))).toEqual(['Kanji', 'Bases', 'Kana']);
    expect(
      names(
        skillPath(skills, [
          link('Bases', 'prerequisite_of', 'Kana'),
          link('Kana', 'prerequisite_of', 'Kanji'),
        ]),
      ),
    ).toEqual(['Bases', 'Kana', 'Kanji']);
  });

  it('shows a skill with parts as a unit, its parts after it (annex A2)', () => {
    const skills = [
      skill('Kana'),
      skill('Hiragana'),
      skill('Katakana'),
      skill('Kanji'),
      skill('Bases'),
    ];
    const links = [
      link('Hiragana', 'part_of', 'Kana'),
      link('Katakana', 'part_of', 'Kana'),
      link('Hiragana', 'prerequisite_of', 'Katakana'),
      link('Bases', 'prerequisite_of', 'Hiragana'),
      link('Kana', 'prerequisite_of', 'Kanji'),
    ];
    // Bases comes before the unit Kana, since one of its parts needs it.
    expect(names(skillPath(skills, links))).toEqual([
      'Bases',
      '[Kana]',
      'Hiragana',
      'Katakana',
      'Kanji',
    ]);
    // With things to know of its own, the head of a unit is a step too.
    const withItems = skills.map((one) => (one.id === 'Kana' ? { ...one, items_total: 2 } : one));
    expect(names(skillPath(withItems, links))).toContain('Kana');
  });

  it('frames a unit with its parts only: what follows a part comes after the frame', () => {
    const skills = [skill('Kana'), skill('Hiragana'), skill('Katakana'), skill('Dakuten')];
    const sections = pathSections(
      skillPath(skills, [
        link('Hiragana', 'part_of', 'Kana'),
        link('Dakuten', 'part_of', 'Hiragana'),
        link('Hiragana', 'prerequisite_of', 'Katakana'),
      ]),
    );
    expect(
      sections.map((section) => [
        section.unit?.skill.id ?? null,
        section.steps.map((step) => step.skill.id),
      ]),
    ).toEqual([
      // Hiragana has parts, deeper: a step of the unit, with its part after it.
      ['Kana', ['Hiragana', 'Dakuten']],
      [null, ['Katakana']],
    ]);
  });

  it('never loses a skill, even in a loop made of two kinds of links', () => {
    const skills = [skill('A'), skill('B')];
    const steps = skillPath(skills, [
      link('A', 'prerequisite_of', 'B'),
      link('B', 'prerequisite_of', 'A'),
    ]);
    expect(names(steps).sort()).toEqual(['A', 'B']);
  });

  it('reads as a path when the prerequisites follow one line', () => {
    const skills = [skill('A'), skill('B'), skill('C')];
    expect(
      isLinear(skills, [link('A', 'prerequisite_of', 'B'), link('B', 'prerequisite_of', 'C')]),
    ).toBe(true);
    expect(
      isLinear(skills, [link('A', 'prerequisite_of', 'B'), link('A', 'prerequisite_of', 'C')]),
    ).toBe(false);
  });

  it('puts « Tu en es là » on the skill last worked on', () => {
    expect(currentSkill([skill('A'), skill('B')])).toBeNull();
    expect(
      currentSkill([
        skill('A', { last_worked_at: '2026-12-15T10:00:00Z' }),
        skill('B', { last_worked_at: '2026-12-16T09:00:00Z' }),
        skill('C'),
      ]),
    ).toBe('B');
  });
});

describe('the tree of a space', () => {
  it('puts a skill below its prerequisites and its whole', () => {
    const skills = [skill('Kana'), skill('Hiragana'), skill('Katakana'), skill('Kanji')];
    const { nodes, edges } = skillTree(skills, skills, [
      link('Hiragana', 'part_of', 'Kana'),
      link('Hiragana', 'prerequisite_of', 'Katakana'),
      link('Katakana', 'prerequisite_of', 'Kanji'),
    ]);
    const row = (id: string) => (nodes.find((node) => node.skill.id === id)?.y ?? -1) / TREE_GAP_Y;
    expect(row('Kana')).toBe(0);
    expect(row('Hiragana')).toBe(1);
    expect(row('Katakana')).toBe(2);
    expect(row('Kanji')).toBe(3);
    // A part hangs under its whole.
    expect(edges).toContainEqual(
      expect.objectContaining({ from: 'Kana', to: 'Hiragana', kind: 'part_of' }),
    );
  });

  it('shows the skills of another space linked by a prerequisite, faded (annex A5)', () => {
    const design = skill('Game design', { space_ids: ['games'] });
    const blueprints = skill('Blueprints', { space_ids: ['ue5'] });
    const audio = skill('Audio', { space_ids: ['ue5'] });
    const { nodes, edges } = skillTree(
      [design],
      [design, blueprints, audio],
      [link('Game design', 'prerequisite_of', 'Blueprints')],
    );
    expect(nodes.map((node) => [node.skill.id, node.external])).toEqual([
      ['Game design', false],
      ['Blueprints', true],
    ]);
    expect(edges).toHaveLength(1);
  });
});

describe('the tally of a skill', () => {
  it('counts the things to know of its parts, at every depth, with its own', () => {
    const skills = [
      skill('Kana', { items_total: 1 }),
      skill('Hiragana', { items_done: 3, items_total: 4, evidence_count: 1 }),
      skill('Katakana', { items_done: 0, items_total: 5 }),
      skill('Dakuten', { items_done: 1, items_total: 2 }),
      skill('Kanji', { items_done: 9, items_total: 9 }),
    ];
    const links = [
      link('Hiragana', 'part_of', 'Kana'),
      link('Katakana', 'part_of', 'Kana'),
      link('Dakuten', 'part_of', 'Hiragana'),
      link('Kana', 'prerequisite_of', 'Kanji'),
    ];
    expect(skillTally('Kana', skills, links)).toEqual({
      done: 4,
      total: 12,
      evidence: 1,
      withParts: true,
    });
    expect(skillTally('Kanji', skills, links)).toEqual({
      done: 9,
      total: 9,
      evidence: 0,
      withParts: false,
    });
  });
});
