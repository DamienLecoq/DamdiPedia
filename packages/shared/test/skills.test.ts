import { describe, expect, it } from 'vitest';
import { profileFromSkills, readSkillLevel, suggestSkillLevel } from '../src/skills';

describe('suggestSkillLevel', () => {
  const suggest = (done: number, total: number, evidence = 0) =>
    suggestSkillLevel({ done, total, evidence });

  it('follows the share of the things to know checked (spec 8.7)', () => {
    expect(suggest(0, 7)).toBe(0);
    expect(suggest(1, 200)).toBe(1);
    expect(suggest(1, 4)).toBe(1);
    expect(suggest(1, 3)).toBe(2);
    expect(suggest(7, 10)).toBe(2);
    expect(suggest(71, 100)).toBe(3);
    expect(suggest(6, 7)).toBe(3);
  });

  it('suggests mastered only with every thing checked and some evidence', () => {
    expect(suggest(5, 5)).toBe(3);
    expect(suggest(5, 5, 1)).toBe(4);
  });

  it('suggests nothing for a skill without things to know', () => {
    expect(suggest(0, 0, 3)).toBeNull();
  });
});

describe('readSkillLevel', () => {
  it('reads a level from 0 to 4, and 0 otherwise', () => {
    expect(readSkillLevel({ level: 3 })).toBe(3);
    expect(readSkillLevel({ level: 7 })).toBe(0);
    expect(readSkillLevel({ level: '2' })).toBe(0);
    expect(readSkillLevel({})).toBe(0);
  });
});

describe('profileFromSkills', () => {
  const spaces = [
    { id: 'jp', name: 'Japonais' },
    { id: 'gtr', name: 'Guitare' },
    { id: 'none', name: 'Vide' },
  ];

  it('lists the levels by space, a shared skill once', () => {
    expect(
      profileFromSkills(spaces, [
        { title: 'Hiragana', level: 2, space_ids: ['jp'] },
        { title: 'Changements d’accords', level: 1, space_ids: ['gtr'] },
        { title: 'Katakana', level: 0, space_ids: ['jp', 'gtr'] },
      ]),
    ).toBe(
      'Niveaux, par espace :\n- Japonais : Hiragana (en cours), Katakana (pas commencé)\n- Guitare : Changements d’accords (découverte)',
    );
  });

  it('gives nothing without skills, and stays short', () => {
    expect(profileFromSkills(spaces, [])).toBe('');
    const many = Array.from({ length: 80 }, (_, index) => ({
      title: `Compétence ${index}`,
      level: 1 as const,
      space_ids: ['jp'],
    }));
    const text = profileFromSkills(spaces, many);
    expect(text.length).toBeLessThanOrEqual(700);
    expect(text.endsWith('…')).toBe(true);
  });
});
