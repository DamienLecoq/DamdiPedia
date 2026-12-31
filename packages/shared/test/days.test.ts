import { describe, expect, it } from 'vitest';
import {
  daysDataSchema,
  emptyDays,
  fieldAdvance,
  readDays,
  spacesOfDay,
  totalOfDays,
  type DaysData,
} from '../src/days';
import type { FieldDef } from '../src/fields';

const STATUS: FieldDef = {
  key: 'statut',
  label: 'Statut',
  kind: 'status',
  options: [
    { value: 'a_jouer', label: 'À jouer' },
    { value: 'en_cours', label: 'En cours' },
    { value: 'fini', label: 'Fini' },
  ],
};
const HOURS: FieldDef = { key: 'heures', label: 'Heures', kind: 'number', unit: 'h' };
const LENGTH: FieldDef = { key: 'temps', label: 'Temps', kind: 'duration' };
const SEEN: FieldDef = { key: 'vue', label: 'Vue', kind: 'checkbox' };
const TYPES = [
  { id: 'jeu', system_kind: null, fields: [STATUS, HOURS, LENGTH, SEEN] },
  { id: 'skill', system_kind: 'skill' as const, fields: [] },
  { id: 'goal', system_kind: 'goal' as const, fields: [] },
];

const DAY = '2026-12-30';

function data(patch: Partial<DaysData>): DaysData {
  return daysDataSchema.parse({
    ...emptyDays(),
    entries: [
      { id: 'hades', title: 'Hades', type_id: 'jeu', space_ids: ['jeux'] },
      { id: 'kana', title: 'Katakana', type_id: 'skill', space_ids: ['japonais'] },
      { id: 'jlpt', title: 'JLPT N5', type_id: 'goal', space_ids: ['japonais'] },
    ],
    ...patch,
  });
}

const change = (entry_id: string, field: string, before: unknown, after: unknown, now = after) => ({
  day: DAY,
  entry_id,
  field,
  before,
  after,
  now,
});

const session = (id: string, patch: object = {}) => ({
  id,
  day: DAY,
  title: '',
  duration_min: null,
  space_ids: ['jeux'],
  text: '',
  picture_id: null,
  created_at: '2026-12-30T18:00:00Z',
  ...patch,
});

describe('fieldAdvance', () => {
  const advance = (def: FieldDef, before: unknown, after: unknown, now = after) =>
    fieldAdvance(def, { before, after, now });

  it('tells a status by its name, except the one everything starts from', () => {
    expect(advance(STATUS, 'en_cours', 'fini')).toEqual({
      key: 'statut',
      label: 'Statut',
      from: null,
      to: 'Fini',
    });
    expect(advance(STATUS, null, 'en_cours')?.to).toBe('En cours');
    expect(advance(STATUS, null, 'a_jouer')).toBeNull();
    expect(advance(STATUS, 'fini', 'a_jouer')).toBeNull();
    expect(advance(STATUS, 'fini', null)).toBeNull();
    expect(advance(STATUS, null, 'retirée depuis')).toBeNull();
  });

  it('tells a box checked, unless it was unchecked since', () => {
    expect(advance(SEEN, false, true)).toEqual({ key: 'vue', label: 'Vue', from: null, to: null });
    expect(advance(SEEN, false, true, false)).toBeNull();
    expect(advance(SEEN, true, false)).toBeNull();
  });

  it('tells a number that grew, not a first value nor one that went down', () => {
    expect(advance(HOURS, 2, 12.5)).toMatchObject({ from: '2 h', to: '12,5 h' });
    expect(advance(LENGTH, 45, 90)).toMatchObject({ from: '45 min', to: '1 h 30' });
    expect(advance(HOURS, null, 12)).toBeNull();
    expect(advance(HOURS, 12, 2)).toBeNull();
  });

  it('leaves out the place of a lesson in its playlist', () => {
    const order: FieldDef = { key: 'ordre', label: 'Ordre', kind: 'number' };
    expect(advance(order, 3, 5)).toBeNull();
  });
});

describe('readDays', () => {
  it('puts sessions, steps forward, entries and words day by day', () => {
    const days = readDays(
      data({
        sessions: [
          session('s1', { duration_min: 45 }),
          session('s2', { duration_min: 30, space_ids: ['japonais'] }),
          session('s3', { day: '2026-12-29' }),
        ],
        items: [{ id: 'i1', day: DAY, entry_id: 'kana', label: 'ligne ア' }],
        changes: [
          change('hades', 'statut', 'en_cours', 'fini'),
          change('kana', 'level', 0, 2),
          change('jlpt', 'status', 'open', 'reached'),
        ],
        worked: [{ day: DAY, entry_id: 'kana', session_id: 's2', note: ' Première ligne vue. ' }],
        notes: [{ day: DAY, rating: 4, note: 'Belle journée.' }],
      }),
      TYPES,
    );
    expect([...days.keys()].sort()).toEqual(['2026-12-29', DAY]);
    const day = days.get(DAY)!;
    expect(day.sessions.map((one) => one.id)).toEqual(['s1', 's2']);
    expect(day.minutes).toBe(75);
    expect(day.rating).toBe(4);
    expect(day.note).toBe('Belle journée.');
    // The goal reached first, then what was learned, then the other entries.
    expect(day.progress.map((one) => one.entry.title)).toEqual(['JLPT N5', 'Katakana', 'Hades']);
    expect(day.progress[1]).toMatchObject({
      level: { from: 0, to: 2 },
      items: ['ligne ア'],
      worked: ['Première ligne vue.'],
    });
    // The goal, the level, the thing to know and the status.
    expect(day.advances).toBe(4);
  });

  it('shows nothing that went back', () => {
    const days = readDays(
      data({
        changes: [
          change('kana', 'level', 3, 2),
          change('jlpt', 'status', 'open', 'abandoned'),
          change('jlpt', 'status', 'open', 'reached', 'open'),
          change('hades', 'heures', 12, 2),
        ],
      }),
      TYPES,
    );
    expect(days.size).toBe(0);
  });

  it('says once an entry added that also moved forward', () => {
    const days = readDays(
      data({
        changes: [change('hades', 'statut', null, 'fini')],
        added: [
          { day: DAY, entry_id: 'hades' },
          { day: DAY, entry_id: 'jlpt' },
        ],
      }),
      TYPES,
    );
    const day = days.get(DAY)!;
    expect(day.progress).toHaveLength(1);
    expect(day.progress[0]).toMatchObject({ added: true, fields: [{ to: 'Fini' }] });
    expect(day.added.map((entry) => entry.title)).toEqual(['JLPT N5']);
    expect(totalOfDays(days.values()).added).toBe(2);
  });

  it('counts a skill only worked on as no step forward', () => {
    const days = readDays(
      data({ worked: [{ day: DAY, entry_id: 'kana', session_id: 's1', note: null }] }),
      TYPES,
    );
    const day = days.get(DAY)!;
    expect(day.progress[0]).toMatchObject({ worked: [], items: [], level: null });
    expect(day.advances).toBe(0);
  });

  it('leaves out what it cannot name: an unknown entry, type or field', () => {
    const days = readDays(
      data({
        items: [{ id: 'i1', day: DAY, entry_id: 'absente', label: 'x' }],
        changes: [change('hades', 'champ retiré', null, 'x'), change('absente', 'statut', 1, 2)],
      }),
      TYPES,
    );
    expect(days.size).toBe(0);
    expect(readDays(data({ changes: [change('hades', 'statut', null, 'fini')] }), []).size).toBe(0);
  });
});

describe('totalOfDays and spacesOfDay', () => {
  it('adds up a period, with the average of the days marked', () => {
    const days = readDays(
      data({
        sessions: [session('s1', { duration_min: 45 }), session('s2', { day: '2026-12-29' })],
        notes: [
          { day: DAY, rating: 5, note: '' },
          { day: '2026-12-29', rating: 2, note: '' },
          { day: '2026-12-28', rating: null, note: 'Repos.' },
        ],
      }),
      TYPES,
    );
    expect(totalOfDays(days.values())).toEqual({
      sessions: 2,
      minutes: 45,
      advances: 0,
      added: 0,
      rated: 2,
      average: 3.5,
    });
    expect(totalOfDays([]).average).toBeNull();
  });

  it('gives the time of each space in a day', () => {
    const days = readDays(
      data({
        sessions: [
          session('s1', { duration_min: 45 }),
          session('s2', { space_ids: ['japonais', 'jeux'], duration_min: 20 }),
          session('s3'),
        ],
      }),
      TYPES,
    );
    expect(spacesOfDay(days.get(DAY)!)).toEqual([
      { space_id: 'jeux', minutes: 45, count: 2 },
      { space_id: 'japonais', minutes: 20, count: 1 },
    ]);
  });
});
