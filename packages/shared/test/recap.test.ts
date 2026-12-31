import { describe, expect, it } from 'vitest';
import {
  emptyDay,
  type Day,
  type DayEntry,
  type DayProgress,
  type DayRating,
  type DaySession,
} from '../src/days';
import { recapOfDays } from '../src/recap';

const entry = (id: string, type_id: string): DayEntry => ({
  id,
  title: id,
  type_id,
  space_ids: [],
});
const kana = entry('Katakana', 'skill');
const verbs = entry('Verbes', 'skill');
const jlpt = entry('JLPT N5', 'goal');
const hades = entry('Hades', 'jeu');
const celeste = entry('Celeste', 'jeu');

const progress = (one: DayEntry, patch: Partial<DayProgress>): DayProgress => ({
  entry: one,
  added: false,
  reached: false,
  level: null,
  items: [],
  fields: [],
  worked: null,
  ...patch,
});
const status = (to: string) => ({ key: 'statut', label: 'Statut', from: null, to });
const hours = (from: string, to: string) => ({ key: 'heures', label: 'Heures', from, to });
const seen = { key: 'vue', label: 'Vue', from: null, to: null };

const session = (space_ids: string[], duration_min: number | null): DaySession => ({
  id: `${space_ids.join()}-${duration_min}`,
  day: '2026-03-01',
  title: '',
  duration_min,
  space_ids,
  text: '',
  picture_id: null,
  created_at: '2026-03-01T18:00:00Z',
});

const day = (at: string, patch: Partial<Day> = {}): Day => ({ ...emptyDay(at), ...patch });
const marked = (at: string, rating: DayRating, patch: Partial<Day> = {}) =>
  day(at, { rating, ...patch });

describe('recapOfDays', () => {
  it('holds nothing for a period without a day', () => {
    expect(recapOfDays([])).toEqual({
      total: { sessions: 0, minutes: 0, advances: 0, added: 0, rated: 0, average: null },
      spaces: [],
      goals: [],
      skills: [],
      states: [],
      growth: [],
      best: [],
    });
  });

  it('adds the time of each space, the most first, a session counting in its first space', () => {
    const recap = recapOfDays([
      day('2026-03-01', { sessions: [session(['guitare'], 30), session(['sport'], null)] }),
      day('2026-03-02', { sessions: [session(['japonais', 'voyage'], 45)] }),
      day('2026-03-03', { sessions: [session(['guitare'], 60), session([], 10)] }),
    ]);
    expect(recap.spaces).toEqual([
      { space_id: 'guitare', minutes: 90, count: 2 },
      { space_id: 'japonais', minutes: 45, count: 1 },
      { space_id: '', minutes: 10, count: 1 },
      { space_id: 'sport', minutes: 0, count: 1 },
    ]);
    expect(recap.total).toMatchObject({ sessions: 5 });
  });

  it('follows a skill from its first level to its last, with all it learned', () => {
    const recap = recapOfDays([
      // Given out of order: the days are put in theirs.
      day('2026-05-02', {
        progress: [progress(kana, { level: { from: 2, to: 3 }, items: ['キ'] })],
      }),
      day('2026-03-01', { progress: [progress(kana, { level: { from: 0, to: 2 } })] }),
      day('2026-04-01', {
        progress: [
          progress(verbs, { items: ['taberu', 'nomu'] }),
          progress(kana, { items: ['ア'] }),
        ],
      }),
    ]);
    expect(recap.skills).toEqual([
      { entry: kana, level: { from: 0, to: 3 }, items: 2 },
      { entry: verbs, level: null, items: 2 },
    ]);
  });

  it('leaves out a skill that was only worked on', () => {
    const recap = recapOfDays([
      day('2026-03-01', { progress: [progress(kana, { worked: ['Lent sur シ et ツ'] })] }),
    ]);
    expect(recap.skills).toEqual([]);
  });

  it('gives a goal once, on the last day it was reached', () => {
    const recap = recapOfDays([
      day('2026-03-01', { progress: [progress(jlpt, { reached: true })] }),
      day('2026-07-05', { progress: [progress(jlpt, { reached: true })] }),
    ]);
    expect(recap.goals).toEqual([{ entry: jlpt, day: '2026-07-05' }]);
  });

  it('groups the entries by the state they ended in, the most common first', () => {
    const lesson = (id: string) => entry(id, 'lecon');
    const recap = recapOfDays([
      day('2026-03-01', {
        progress: [
          progress(hades, { fields: [status('En cours')] }),
          progress(celeste, { fields: [status('En cours')] }),
          progress(lesson('L1'), { fields: [seen] }),
          progress(lesson('L2'), { fields: [seen] }),
        ],
      }),
      day('2026-04-01', { progress: [progress(hades, { fields: [status('Fini')] })] }),
    ]);
    expect(
      recap.states.map(({ type_id, label, to, entries }) => [
        type_id,
        label,
        to,
        entries.map((one) => one.id),
      ]),
    ).toEqual([
      ['lecon', 'Vue', null, ['L1', 'L2']],
      ['jeu', 'Statut', 'Fini', ['Hades']],
      ['jeu', 'Statut', 'En cours', ['Celeste']],
    ]);
  });

  it('says how far a number went, those that grew most often first', () => {
    const recap = recapOfDays([
      day('2026-03-01', {
        progress: [
          progress(celeste, { fields: [hours('1 h', '3 h')] }),
          progress(hades, { fields: [hours('2 h', '5 h')] }),
        ],
      }),
      day('2026-04-01', {
        progress: [progress(hades, { fields: [hours('5 h', '12 h'), status('Fini')] })],
      }),
    ]);
    expect(recap.growth).toEqual([
      { entry: hades, label: 'Heures', from: '2 h', to: '12 h' },
      { entry: celeste, label: 'Heures', from: '1 h', to: '3 h' },
    ]);
  });

  it('keeps the days marked 4 or 5, the best first, those with words before the others', () => {
    const recap = recapOfDays([
      marked('2026-03-01', 3, { note: 'Sans plus' }),
      marked('2026-03-02', 4),
      marked('2026-03-03', 5),
      marked('2026-03-04', 5, { note: 'Concert !' }),
      marked('2026-03-05', 4, { advances: 3 }),
      day('2026-03-06'),
    ]);
    expect(recap.best.map((at) => at.day)).toEqual([
      '2026-03-04',
      '2026-03-03',
      '2026-03-05',
      '2026-03-02',
    ]);
    expect(recap.total).toMatchObject({ rated: 5, average: 4.2 });
  });
});
