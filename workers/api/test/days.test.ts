import type { DaysData } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { daysForAi, periodProblem, type DayNames } from '../src/base/days';
import type { StoredGoal } from '../src/librarian/store';
import {
  DECEMBER_DAYS,
  fakeStore,
  GOALS,
  IDS,
  SESSION_TYPE,
  SKILL_TYPE,
  SPACES,
  TYPES,
} from './fixtures';

/** The days as an AI reads them (step 14, lot 2). */

const NAMES: DayNames = {
  entry: (_id, title) => ({ title }),
  day: (day) => ({ link: day }),
};

const GOAL_TYPE = { id: 'goal', name: 'Objectif', fields: [], space_ids: [], system_kind: 'goal' };

async function read(
  from: string,
  to: string,
  days: Partial<DaysData> = DECEMBER_DAYS,
  goals: StoredGoal[] = [],
) {
  const store = fakeStore({ days, goals });
  const told = await daysForAi(
    store,
    { from, to },
    { spaces: SPACES, types: [...TYPES, SKILL_TYPE, SESSION_TYPE, GOAL_TYPE] },
    NAMES,
  );
  return { store, told };
}

describe('periodProblem', () => {
  it('takes a year and a bit, in the right order', () => {
    expect(periodProblem('2026-12-14', '2026-12-14')).toBeNull();
    expect(periodProblem('2026-01-01', '2026-12-31')).toBeNull();
    expect(periodProblem('2026-12-14', '2026-12-13')).toBe(
      'La date de fin vient avant la date de début.',
    );
    expect(periodProblem('2025-01-01', '2026-12-31')).toBe('Au plus un an à la fois.');
  });
});

describe('daysForAi', () => {
  it('tells a month day by day: its mark, its words, its sessions, what moved', async () => {
    const { store, told } = await read('2026-12-01', '2026-12-31');
    expect(store.readDays).toHaveBeenCalledWith('2026-12-01', '2026-12-31', { texts: true });
    expect(told).toEqual({
      period: { from: '2026-12-01', to: '2026-12-31' },
      total: {
        sessions: 2,
        time: '45 min',
        steps_forward: 4,
        average_mark: '3,5/5',
        days_marked: 2,
      },
      days: [
        {
          link: '2026-12-12',
          date: '2026-12-12',
          mark: '5/5',
          words: 'Enfin en entier !',
          sessions: [
            {
              title: 'Séance du 12 décembre',
              spaces: ['Guitare'],
              time: '45 min',
              excerpt: 'Wonderwall en entier.',
            },
          ],
          moved_forward: [
            {
              title: 'Wonderwall',
              type: 'Morceau',
              what: ['Statut : Appris', 'BPM : 80 bpm → 87 bpm'],
            },
          ],
        },
        {
          link: '2026-12-14',
          date: '2026-12-14',
          sessions: [{ title: 'Les katakana', spaces: ['Japonais'], excerpt: 'Lu un menu.' }],
          moved_forward: [
            {
              title: 'Katakana',
              type: 'Compétence',
              what: ['niveau : Découverte → En cours', 'appris : règles de katakanisation'],
              worked_on: true,
              said_in_session: ['Lent sur シ et ツ.'],
            },
          ],
          entries_added: [{ title: 'Leçon 3', type: 'Leçon' }],
        },
        { link: '2026-12-20', date: '2026-12-20', mark: '2/5' },
      ],
    });
  });

  it('tells a year by what it adds up to, without the texts of its sessions', async () => {
    const { store, told } = await read('2026-01-01', '2026-12-31', {
      ...DECEMBER_DAYS,
      sessions: [
        ...(DECEMBER_DAYS.sessions ?? []),
        {
          id: '00000000-0000-4000-8000-0000000000d3',
          day: '2026-03-02',
          title: '',
          duration_min: 90,
          space_ids: [IDS.japonais],
          text: '',
          picture_id: null,
          created_at: '2026-03-02T18:00:00Z',
        },
      ],
    });
    expect(store.readDays).toHaveBeenCalledWith('2026-01-01', '2026-12-31', { texts: false });
    expect(told).toEqual({
      period: { from: '2026-01-01', to: '2026-12-31' },
      total: {
        sessions: 3,
        time: '2 h 15',
        steps_forward: 4,
        average_mark: '3,5/5',
        days_marked: 2,
      },
      by_space: [
        { space: 'Japonais', sessions: 2, time: '1 h 30' },
        { space: 'Guitare', sessions: 1, time: '45 min' },
      ],
      by_month: [
        { month: '2026-03', sessions: 1, time: '1 h 30', steps_forward: 0 },
        {
          month: '2026-12',
          sessions: 2,
          time: '45 min',
          steps_forward: 4,
          average_mark: '3,5/5',
          days_marked: 2,
        },
      ],
      goals: [],
      skills: [{ title: 'Katakana', level: 'Découverte → En cours', things_learned: 1 }],
      entries: [{ type: 'Morceau', state: 'Appris', count: 1, which: [{ title: 'Wonderwall' }] }],
      grown: [{ title: 'Wonderwall', what: 'BPM : 80 bpm → 87 bpm' }],
      days_spoken_of: [
        { link: '2026-12-12', date: '2026-12-12', mark: '5/5', words: 'Enfin en entier !' },
        { link: '2026-12-20', date: '2026-12-20', mark: '2/5' },
      ],
      detail: 'Pour lire les jours un par un, demande 31 jours au plus.',
    });
  });

  it('tells a long period with the goals of its years, and those reached meanwhile', async () => {
    const [played, , , menu] = GOALS;
    if (!played || !menu) throw new Error('No goal');
    const days: Partial<DaysData> = {
      ...DECEMBER_DAYS,
      changes: [
        {
          day: '2026-12-12',
          entry_id: played.id,
          field: 'status',
          before: 'open',
          after: 'reached',
          now: 'reached',
        },
      ],
      entries: [
        ...(DECEMBER_DAYS.entries ?? []),
        { id: played.id, title: played.title, type_id: 'goal', space_ids: played.space_ids },
      ],
    };
    const { told } = await read('2026-01-01', '2026-12-31', days, GOALS);
    expect(told.goals).toEqual([
      // For no year, reached in this one; for a day of it; given up; those of 2027 wait for theirs.
      { title: 'Jouer un morceau en entier', state: 'atteint', reached_on: '2026-12-12' },
      { title: 'Passer le JLPT N5', state: 'ouvert', year: 2026, target_date: '2026-12-06' },
      { title: 'Lire six livres', state: 'abandonné', year: 2026 },
    ]);

    // Across two years, both; and none asked for a month, told day by day.
    const winter = await read('2026-11-01', '2027-01-31', {}, [...GOALS, { ...menu, title: ' ' }]);
    expect((winter.told.goals as Array<{ title: string }>).map((goal) => goal.title)).toEqual([
      'Passer le JLPT N5',
      'Lire six livres',
      'Lire un menu au restaurant',
      'Passer le permis',
      'Sans titre',
    ]);
    const month = await read('2026-12-01', '2026-12-31', days, GOALS);
    expect(month.told).not.toHaveProperty('goals');
    expect(month.store.listGoals).not.toHaveBeenCalled();
    expect(month.told.days).toMatchObject([
      { moved_forward: [{ title: 'Jouer un morceau en entier', what: ['objectif atteint'] }] },
      {},
      {},
    ]);
  });

  it('tells day by day up to 31 days', async () => {
    expect((await read('2026-12-01', '2026-12-31')).told).toHaveProperty('days');
    expect((await read('2026-11-30', '2026-12-31')).told).not.toHaveProperty('days');
  });

  it('says nothing of a period that holds nothing', async () => {
    const { told } = await read('2026-06-01', '2026-06-07', {});
    expect(told).toEqual({
      period: { from: '2026-06-01', to: '2026-06-07' },
      total: { sessions: 0, steps_forward: 0 },
      days: [],
    });
  });

  it('keeps an answer short: the entries added, the days spoken of and their words', async () => {
    const lessons = Array.from({ length: 18 }, (_, index) => ({
      id: `lecon-${index}`,
      title: `Leçon ${index + 1}`,
      type_id: IDS.lecon,
      space_ids: [IDS.japonais],
    }));
    const added = await read('2026-12-14', '2026-12-14', {
      entries: lessons,
      added: lessons.map((lesson) => ({ day: '2026-12-14', entry_id: lesson.id })),
    });
    const [day] = added.told.days as Array<Record<string, unknown>>;
    expect(day?.entries_added).toHaveLength(15);
    expect(day?.more_added).toBe(3);

    // 70 days marked: those with words are kept first, then the best marks, told in their order.
    const pad = (value: number) => String(value).padStart(2, '0');
    const spoken = await read('2026-01-01', '2026-12-31', {
      notes: Array.from({ length: 70 }, (_, index) => ({
        day: `2026-${pad(1 + Math.floor(index / 28))}-${pad(1 + (index % 28))}`,
        rating: index < 20 ? (1 as const) : (4 as const),
        note: index === 0 ? 'mot '.repeat(100) : '',
      })),
    });
    const told = spoken.told.days_spoken_of as Array<{ date: string; words?: string }>;
    expect(told).toHaveLength(60);
    expect(told[0]?.date).toBe('2026-01-01');
    expect(told[0]?.words).toHaveLength(200);
    expect(told.map((one) => one.date)).toEqual([...told.map((one) => one.date)].sort());
    expect(spoken.told.more_days_spoken_of).toBe(10);
  });
});
