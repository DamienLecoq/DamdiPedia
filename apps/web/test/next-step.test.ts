import { describe, expect, it } from 'vitest';
import type {
  NextLesson,
  SessionSummary,
  SkillItem,
  SkillLink,
  SkillSummary,
} from '../src/data/repo';
import {
  lessonSeen,
  MAX_IDEAS,
  prune,
  setAside,
  skillIdeas,
  snooze,
  todayIdeas,
  type NextStepData,
} from '../src/skills/next-step';

const TODAY = '2026-12-16';

function skill(id: string, space: string, patch: Partial<SkillSummary> = {}): SkillSummary {
  return {
    id,
    title: id,
    fields: {},
    level: 0,
    level_set_at: null,
    space_ids: [space],
    items_done: 0,
    items_total: 0,
    evidence_count: 0,
    last_worked_at: null,
    created_at: `2026-12-01T10:00:0${id.length}Z`,
    updated_at: '2026-12-01T10:00:00Z',
    ...patch,
  };
}

function item(id: string, skillId: string, position: number, done = false): SkillItem {
  return {
    id,
    skill_id: skillId,
    label: id,
    position,
    done,
    done_at: null,
    evidence_entry_id: null,
    resources: [],
    created_at: '2026-12-01T10:00:00Z',
  };
}

function session(id: string, space: string, date: string, difficulties: string[]): SessionSummary {
  return {
    id,
    date,
    duration_min: null,
    content_text: '',
    difficulties,
    space_ids: [space],
    created_at: `${date}T18:00:00Z`,
    picture_id: null,
  };
}

function link(from: string, to: string, kind: string): SkillLink {
  return { id: `${from}-${kind}-${to}`, from_id: from, to_id: to, kind };
}

function lesson(id: string, space: string, remaining = 3): NextLesson {
  return {
    playlist_id: `pl-${space}`,
    playlist_title: 'Cours de japonais !',
    space_ids: [space],
    lesson_id: id,
    lesson_title: id,
    lesson_fields: { video: `https://www.youtube.com/watch?v=${id}`, ordre: 1, vue: false },
    remaining,
  };
}

function data(patch: Partial<NextStepData>): NextStepData {
  return {
    skills: [],
    links: [],
    openItems: [],
    sessions: [],
    lessons: [],
    settings: { off: false, snoozed: {}, done: {} },
    today: TODAY,
    ...patch,
  };
}

// Japanese: Hiragana, then Katakana. Guitar: Changements d'accords.
const hiragana = skill('hira', 'jp', { items_total: 2 });
const katakana = skill('kata', 'jp', { items_total: 1 });
const chords = skill('chords', 'gt', { items_total: 1 });
const after = link('hira', 'kata', 'prerequisite_of');

describe('the next step, on « Aujourd’hui » (spec 6.7)', () => {
  it('proposes the next thing to know first, then a difficulty, then a level', () => {
    const ideas = todayIdeas(
      ['jp'],
      data({
        skills: [{ ...hiragana, items_done: 2, items_total: 3 }, katakana],
        links: [after],
        openItems: [item('ka', 'hira', 2), item('a', 'kata', 0)],
        sessions: [session('s1', 'jp', '2026-12-15', ['ぬ et め'])],
      }),
    );
    expect(ideas.map((idea) => idea.key)).toEqual([
      'item:ka',
      'difficulty:s1:ぬ et め',
      // 2 of 3 checked: in progress, while the level chosen is « Pas commencé ».
      'level:hira:2',
    ]);
  });

  it('proposes the next lesson of a playlist after the thing to know, in its space only', () => {
    const ideas = todayIdeas(
      ['jp', 'gt'],
      data({
        skills: [hiragana],
        openItems: [item('ka', 'hira', 2)],
        sessions: [session('s1', 'jp', '2026-12-15', ['ぬ et め'])],
        lessons: [lesson('l1', 'jp'), lesson('g1', 'gt')],
      }),
    );
    expect(ideas.map((idea) => idea.key)).toEqual([
      'item:ka',
      'lesson:l1',
      'difficulty:s1:ぬ et め',
    ]);
    // A lesson put aside today waits for tomorrow; the panel of a skill never shows one.
    expect(
      todayIdeas(
        ['gt'],
        data({
          lessons: [lesson('g1', 'gt')],
          settings: snooze(data({}).settings, 'lesson:g1', TODAY),
        }),
      ),
    ).toEqual([]);
    expect(
      skillIdeas(
        'hira',
        'jp',
        new Set(),
        data({ skills: [hiragana], lessons: [lesson('l1', 'jp')] }),
      ),
    ).toEqual([]);
  });

  it('asks about a thing to know whose lesson was seen, and leaves out the lesson it points to', () => {
    const withLesson = (patch: Partial<SkillItem>, id: string, seen: boolean): SkillItem => ({
      ...item(patch.id ?? '', patch.skill_id ?? '', patch.position ?? 0),
      ...patch,
      resources: [
        {
          entry_id: id,
          title: id,
          seen,
          file_id: null,
          file_name: null,
          file_kind: null,
          page: null,
          transcript_id: null,
          transcript_name: null,
          start_s: null,
        },
      ],
    });
    const items = [
      withLesson({ id: 'a', skill_id: 'hira', position: 0 }, 'l1', false),
      withLesson({ id: 'ka', skill_id: 'hira', position: 1 }, 'l2', true),
    ];
    const ideas = todayIdeas(
      ['jp'],
      data({ skills: [hiragana], openItems: items, lessons: [lesson('l1', 'jp')] }),
    );
    // « Tu as vu l2 » first, then the next thing to know, which leads to l1 already.
    expect(ideas.map((idea) => idea.key)).toEqual(['item:ka', 'item:a']);
    const seenItem = items[1] as SkillItem;
    expect(lessonSeen(seenItem)).toBe(true);
    expect(lessonSeen({ ...seenItem, done: true })).toBe(false);
    expect(
      skillIdeas('hira', 'jp', new Set(), data({ skills: [hiragana], openItems: items })).map(
        (idea) => idea.key,
      ),
    ).toEqual(['item:ka', 'item:a']);
  });

  it('picks the thing to know along the path, from the skill last worked on', () => {
    const ideas = todayIdeas(
      ['jp'],
      data({
        skills: [hiragana, { ...katakana, last_worked_at: '2026-12-15T10:00:00Z' }],
        links: [after],
        openItems: [item('a', 'hira', 0), item('ka', 'kata', 0)],
      }),
    );
    expect(ideas[0]).toMatchObject({ kind: 'item', item: { id: 'ka' }, skill: { id: 'kata' } });
  });

  it('comes back to the start of the path when the skill last worked on is done', () => {
    const ideas = todayIdeas(
      ['jp'],
      data({
        skills: [hiragana, { ...katakana, last_worked_at: '2026-12-15T10:00:00Z' }],
        links: [after],
        openItems: [item('a', 'hira', 1), item('i', 'hira', 0)],
      }),
    );
    expect(ideas[0]).toMatchObject({ kind: 'item', item: { id: 'i' } });
  });

  it('puts the space last active first: just after a guitar session, the idea is the guitar', () => {
    const ideas = todayIdeas(
      ['jp', 'gt'],
      data({
        skills: [hiragana, chords],
        openItems: [item('a', 'hira', 0), item('em7', 'chords', 0)],
        sessions: [
          session('guitar', 'gt', '2026-12-16', []),
          session('japanese', 'jp', '2026-12-14', []),
        ],
      }),
    );
    expect(ideas.map((idea) => idea.key)).toEqual(['item:em7', 'item:a']);
  });

  it('keeps MAX_IDEAS, and leaves out old sessions, trashed skills and other spaces', () => {
    const ideas = todayIdeas(
      ['gt'],
      data({
        skills: [chords],
        openItems: [item('em7', 'chords', 0), item('lost', 'trashed', 0)],
        sessions: [
          session('s1', 'gt', '2026-12-16', ['Em7 → G', 'le barré', 'le rythme']),
          session('old', 'gt', '2026-11-20', ['trop vieux']),
          session('jp', 'jp', '2026-12-16', ['autre espace']),
        ],
      }),
    );
    expect(ideas).toHaveLength(MAX_IDEAS);
    expect(ideas.map((idea) => idea.key)).toEqual([
      'item:em7',
      'difficulty:s1:Em7 → G',
      'difficulty:s1:le barré',
    ]);
  });

  it('makes up nothing when no rule applies, and nothing when turned off', () => {
    expect(todayIdeas(['jp'], data({ skills: [skill('x', 'jp')] }))).toEqual([]);
    const off = data({
      skills: [hiragana],
      openItems: [item('a', 'hira', 0)],
      settings: { off: true, snoozed: {}, done: {} },
    });
    expect(todayIdeas(['jp'], off)).toEqual([]);
  });

  it('hides an idea put aside today, until tomorrow, and a difficulty set aside', () => {
    const base = data({
      skills: [hiragana],
      openItems: [item('a', 'hira', 0)],
      sessions: [session('s1', 'jp', '2026-12-15', ['ぬ'])],
    });
    const later = snooze(base.settings, 'item:a', TODAY);
    expect(todayIdeas(['jp'], { ...base, settings: later }).map((idea) => idea.key)).toEqual([
      'difficulty:s1:ぬ',
    ]);
    expect(
      todayIdeas(['jp'], { ...base, settings: later, today: '2026-12-17' }).map((idea) => idea.key),
    ).toEqual(['item:a', 'difficulty:s1:ぬ']);

    const settled = setAside(base.settings, 'difficulty:s1:ぬ', TODAY);
    expect(todayIdeas(['jp'], { ...base, settings: settled }).map((idea) => idea.key)).toEqual([
      'item:a',
    ]);
  });
});

describe('the next step, in the panel of a skill', () => {
  it('gives the next thing to know of its parts to a unit without its own', () => {
    const kana = skill('kana', 'jp');
    const ideas = skillIdeas(
      'kana',
      'jp',
      new Set(),
      data({
        skills: [kana, hiragana, katakana],
        links: [after, link('hira', 'kana', 'part_of'), link('kata', 'kana', 'part_of')],
        openItems: [item('ka', 'kata', 0), item('a', 'hira', 1)],
      }),
    );
    expect(ideas[0]).toMatchObject({ kind: 'item', item: { id: 'a' }, skill: { id: 'hira' } });
  });

  it('keeps the difficulties of the recent sessions that prove it, and its level', () => {
    const ideas = skillIdeas(
      'chords',
      'gt',
      new Set(['proof']),
      data({
        skills: [{ ...chords, items_done: 1, evidence_count: 1 }],
        sessions: [
          session('proof', 'gt', '2026-12-15', ['Em7 → G']),
          session('other', 'gt', '2026-12-15', ['autre chose']),
        ],
      }),
    );
    expect(ideas.map((idea) => idea.key)).toEqual(['difficulty:proof:Em7 → G', 'level:chords:4']);
  });

  it('is empty when everything is checked and the level is the one suggested', () => {
    const done = { ...chords, items_done: 1, level: 4 as const, evidence_count: 1 };
    expect(skillIdeas('chords', 'gt', new Set(), data({ skills: [done] }))).toEqual([]);
  });
});

describe('what is kept of the ideas put aside', () => {
  it('forgets the ideas put aside another day, and the difficulties set aside long ago', () => {
    expect(
      prune(
        {
          off: false,
          snoozed: { 'item:a': '2026-12-15', 'item:b': TODAY },
          done: { 'difficulty:old': '2026-11-20', 'difficulty:new': '2026-12-10' },
        },
        TODAY,
      ),
    ).toEqual({
      off: false,
      snoozed: { 'item:b': TODAY },
      done: { 'difficulty:new': '2026-12-10' },
    });
  });
});
