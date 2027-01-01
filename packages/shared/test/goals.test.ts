import { describe, expect, it } from 'vitest';
import { goalTitles, readGoal, skillsOfGoals, yearOfGoal } from '../src';

describe('a goal', () => {
  it('reads its state, its year and the day it aims at', () => {
    expect(readGoal({ status: 'reached', year: 2027, target_date: '2027-03-01' })).toEqual({
      status: 'reached',
      year: 2027,
      target_date: '2027-03-01',
    });
  });

  it('is open, for no year and no day, when its fields say nothing that holds', () => {
    const nothing = { status: 'open', year: null, target_date: null };
    expect(readGoal({})).toEqual(nothing);
    expect(readGoal({ status: 'late', year: '2027', target_date: 'mars' })).toEqual(nothing);
    expect(readGoal({ year: 2027.5 }).year).toBeNull();
    expect(readGoal({ year: 27 }).year).toBeNull();
    expect(readGoal({ year: 20270 }).year).toBeNull();
  });

  it('belongs to its year, else to the one of its day', () => {
    expect(yearOfGoal({ year: 2028, target_date: '2027-03-01' })).toBe(2028);
    expect(yearOfGoal({ year: null, target_date: '2027-03-01' })).toBe(2027);
    expect(yearOfGoal({ year: null, target_date: null })).toBeNull();
  });
});

describe('the skills that serve a goal', () => {
  const skills = [{ id: 'hiragana' }, { id: 'katakana' }];

  it('are those linked to it, from either side; two skills linked together serve none', () => {
    const served = skillsOfGoals(
      [
        { from_id: 'goal', to_id: 'hiragana' },
        { from_id: 'katakana', to_id: 'goal' },
        { from_id: 'hiragana', to_id: 'katakana' },
        { from_id: 'goal', to_id: 'somewhere else' },
      ],
      skills,
    );
    expect([...served]).toEqual([['goal', [{ id: 'hiragana' }, { id: 'katakana' }]]]);
  });
});

describe('goals typed or pasted', () => {
  it('makes one per line, without the empty ones', () => {
    expect(goalTitles('Passer le permis')).toEqual(['Passer le permis']);
    expect(goalTitles(' Passer le permis \r\n\r\n  Aller   au Japon\n')).toEqual([
      'Passer le permis',
      'Aller au Japon',
    ]);
    expect(goalTitles(' \n ')).toEqual([]);
  });

  it('drops the marks of a list, and only those', () => {
    expect(
      goalTitles(
        [
          '- Passer le permis',
          '• Aller au Japon',
          '1. Finir un jeu',
          '2) Courir 10 km',
          '- [ ] Lire un manga',
          '[x] Jouer un morceau',
          '☐ Apprendre les kanji',
        ].join('\n'),
      ),
    ).toEqual([
      'Passer le permis',
      'Aller au Japon',
      'Finir un jeu',
      'Courir 10 km',
      'Lire un manga',
      'Jouer un morceau',
      'Apprendre les kanji',
    ]);
    // A number, a dash or brackets that belong to the title stay.
    expect(goalTitles('10 km en 50 minutes\n-10 % de sucre\n3.5 de moyenne')).toEqual([
      '10 km en 50 minutes',
      '-10 % de sucre',
      '3.5 de moyenne',
    ]);
  });
});
