import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  RepoError,
  type GoalSummary,
  type NextLesson,
  type SkillItem,
  type SkillSummary,
  type SpaceEntry,
} from '../src/data/repo';
import {
  keepCheck,
  keepPlaces,
  readKeptChanges,
  sendKeptChanges,
  type ChangeSender,
  type KeptChange,
} from '../src/entry/kept-changes';
import {
  keepFields,
  readKeptEdit,
  readKeptEdits,
  sendKeptEdits,
  withKeptFields,
} from '../src/entry/kept-edits';
import {
  withKeptEntries,
  withKeptGoals,
  withKeptItems,
  withKeptLessons,
  withKeptOpenItems,
  withKeptPlacements,
  withKeptSkills,
} from '../src/entry/kept-view';

/** What is kept of a gesture on this device, and what the lists show meanwhile (step 13, lot 2). */

const USER = 'user-a';
const HADES = { id: 'hades', title: 'Hades', fields: { statut: 'backlog', note: 19 } };
const KANA = { skillId: 'kana', title: 'Kana' };
const LIST = { id: 'list', name: 'Mes jeux' };

afterEach(() => {
  vi.restoreAllMocks();
});

function keptEdit(id: string) {
  const edit = readKeptEdit(USER, id);
  if (!edit) throw new Error(`nothing kept for ${id}`);
  return edit;
}

describe('the fields changed in one gesture', () => {
  it('keeps those that change, from the value they had, and nothing when none does', () => {
    keepFields(USER, HADES, { ...HADES.fields });
    expect(readKeptEdits(USER)).toEqual([]);

    keepFields(USER, HADES, { statut: 'en_cours', note: 19 });
    expect(keptEdit('hades')).toMatchObject({
      title: 'Hades',
      base: { fields: { statut: 'backlog' } },
      patch: { fields: { statut: 'en_cours' } },
      rev: 1,
    });
    // What changed elsewhere meanwhile shows; what was changed here stays over it.
    expect(withKeptFields({ statut: 'fini', note: 20, heures: 4 }, keptEdit('hades'))).toEqual({
      statut: 'en_cours',
      note: 20,
      heures: 4,
    });
  });

  it('takes out a field left empty', () => {
    keepFields(USER, HADES, { note: 19 });
    expect(keptEdit('hades').patch).toEqual({ fields: {} });
    expect(withKeptFields(HADES.fields, keptEdit('hades'))).toEqual({ note: 19 });
  });

  it('sends a value put back too: the first one may be on its way', () => {
    keepFields(USER, HADES, { ...HADES.fields, statut: 'fini' });
    keepFields(USER, { ...HADES, fields: { statut: 'fini', note: 19 } }, HADES.fields);
    expect(keptEdit('hades')).toMatchObject({
      base: { fields: { statut: 'fini' } },
      patch: { fields: { statut: 'backlog' } },
      rev: 2,
    });
  });

  it('sends next what changed during a sending, and only that', async () => {
    keepFields(USER, HADES, { ...HADES.fields, statut: 'fini' });
    const sent: unknown[] = [];
    const sender = {
      apply: () => {
        sent.push(keptEdit('hades').patch.fields);
        if (sent.length === 1) keepFields(USER, HADES, { ...HADES.fields, note: 20 });
        return Promise.resolve({ conflict: false, fields: { statut: 'fini', note: 19, regle: 1 } });
      },
      applied: () => undefined,
      gone: () => undefined,
    };
    await sendKeptEdits(USER, sender);
    expect(keptEdit('hades')).toMatchObject({
      base: { fields: { note: 19 } },
      patch: { fields: { note: 20 } },
    });
    await sendKeptEdits(USER, sender);
    expect(sent).toEqual([{ statut: 'fini' }, { note: 20 }]);
    expect(readKeptEdits(USER)).toEqual([]);
  });

  it('goes on after an entry refused, and keeps that one', async () => {
    keepFields(USER, HADES, { ...HADES.fields, statut: 'fini' });
    keepFields(USER, { id: 'zelda', title: 'Zelda', fields: {} }, { statut: 'fini' });
    const answer = await sendKeptEdits(USER, {
      apply: ({ entryId, patch }) =>
        entryId === 'hades'
          ? Promise.reject(new RepoError('invalid'))
          : Promise.resolve({ conflict: false, fields: patch.fields ?? {} }),
      applied: () => undefined,
      gone: () => undefined,
    });
    expect(answer).toEqual({ sent: 1, failed: true });
    expect(readKeptEdits(USER).map((edit) => edit.entryId)).toEqual(['hades']);
  });

  it('keeps them in the tab when this browser stores nothing', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    keepFields(USER, HADES, { ...HADES.fields, statut: 'fini' });
    expect(keptEdit('hades').patch.fields).toEqual({ statut: 'fini' });
    await sendKeptEdits(USER, {
      apply: () => Promise.resolve({ conflict: false, fields: { statut: 'fini', note: 19 } }),
      applied: () => undefined,
      gone: () => undefined,
    });
    expect(readKeptEdits(USER)).toEqual([]);
  });
});

describe('what was checked and placed', () => {
  const quiet = { applied: () => undefined };

  it('keeps the last gesture on each thing', () => {
    keepCheck(USER, { id: 'a', ...KANA, done: true });
    keepCheck(USER, { id: 'i', ...KANA, done: true });
    keepCheck(USER, { id: 'a', ...KANA, done: false });
    keepPlaces(USER, LIST, [{ entry_id: 'hades', tier: 's', rank: 0 }], ['zelda']);
    keepPlaces(USER, LIST, [{ entry_id: 'hades', tier: 'a', rank: 2 }], []);
    expect(readKeptChanges(USER)).toMatchObject([
      { kind: 'check', id: 'i', done: true, was: false, rev: 1 },
      { kind: 'check', id: 'a', done: false, was: false, rev: 2 },
      { kind: 'place', viewId: 'list', entryId: 'hades', tier: 'a', rank: 2, rev: 2 },
      { kind: 'place', viewId: 'list', entryId: 'zelda', tier: null, rev: 1 },
    ]);
    expect(readKeptChanges('user-b')).toEqual([]);
  });

  it('sends them in one go, then what came meanwhile', async () => {
    keepCheck(USER, { id: 'a', ...KANA, done: true });
    keepCheck(USER, { id: 'i', ...KANA, done: true });
    const sent: string[][] = [];
    const told: number[] = [];
    const sender: ChangeSender = {
      apply: (changes) => {
        sent.push(changes.map((one) => (one.kind === 'check' ? `${one.id}:${one.done}` : '')));
        if (sent.length === 1) keepCheck(USER, { id: 'a', ...KANA, done: false });
        return Promise.resolve();
      },
      applied: (changes) => told.push(changes.length),
    };
    expect(await sendKeptChanges(USER, sender)).toEqual({ failed: false });
    // Unchecked during the sending: from checked, which the base now holds.
    expect(readKeptChanges(USER)).toMatchObject([{ id: 'a', done: false, was: true }]);
    await sendKeptChanges(USER, sender);
    await sendKeptChanges(USER, sender);
    expect(sent).toEqual([['a:true', 'i:true'], ['a:false']]);
    expect(told).toEqual([2, 1]);
    expect(readKeptChanges(USER)).toEqual([]);
  });

  it('keeps them all when they cannot be sent', async () => {
    keepCheck(USER, { id: 'a', ...KANA, done: true });
    const failing = { ...quiet, apply: () => Promise.reject(new RepoError('network')) };
    expect(await sendKeptChanges(USER, failing)).toEqual({ failed: true });
    expect(readKeptChanges(USER)).toHaveLength(1);
  });

  it('leaves out what it cannot read', () => {
    localStorage.setItem(
      `damdipedia:kept-changes:${USER}`,
      JSON.stringify([{ kind: 'check', id: 'a' }, { kind: 'place', viewId: 'list' }, 3, null]),
    );
    expect(readKeptChanges(USER)).toEqual([]);
  });
});

describe('what the lists show meanwhile', () => {
  const AT = '2026-12-31T10:00:00.000Z';
  const check = (id: string, done: boolean, was = !done): KeptChange => ({
    kind: 'check',
    id,
    ...KANA,
    done,
    was,
    at: AT,
    rev: 1,
  });
  const skill = {
    id: 'kana',
    title: 'Kana',
    fields: { level: 0 },
    level: 0,
    level_set_at: null,
    items_done: 1,
    items_total: 3,
    last_worked_at: '2026-12-01T10:00:00Z',
  } as unknown as SkillSummary;
  const items = [
    { id: 'a', label: 'あ', done: true, done_at: '2026-12-01T10:00:00Z' },
    { id: 'i', label: 'い', done: false, done_at: null },
  ] as unknown as SkillItem[];

  it('gives back the same lists when nothing of them changed here', () => {
    const entries = [HADES] as unknown as SpaceEntry[];
    const goals = [{ id: 'g', title: 'Lire' }] as unknown as GoalSummary[];
    const other = { ...check('x', true), skillId: 'kanji' } as KeptChange;
    keepFields(USER, { id: 'zelda', title: 'Zelda', fields: {} }, { statut: 'fini' });
    const edits = readKeptEdits(USER);
    expect(withKeptEntries(entries, edits)).toBe(entries);
    expect(withKeptSkills([skill], edits, [other])[0]).toBe(skill);
    expect(withKeptGoals(goals, edits)).toBe(goals);
    expect(withKeptItems(items, [other])).toBe(items);
    expect(withKeptPlacements('list', [], [other])).toEqual([]);
  });

  it('counts the things checked here, and dates the last work on the skill', () => {
    const [checked] = withKeptSkills([skill], [], [check('i', true)]);
    expect(checked).toMatchObject({ items_done: 2, last_worked_at: AT });
    expect(withKeptSkills([skill], [], [check('a', false)])[0]).toMatchObject({
      items_done: 0,
      last_worked_at: skill.last_worked_at,
    });
    // Checked then unchecked: as before. Counted already when it was read: no more than all.
    expect(withKeptSkills([skill], [], [check('i', false, false)])[0]?.items_done).toBe(1);
    const full = { ...skill, items_done: 3 };
    expect(withKeptSkills([full], [], [check('i', true)])[0]?.items_done).toBe(3);
  });

  it('shows the level chosen, the things checked, and the ones left', () => {
    keepFields(USER, skill, { level: 3, level_set_at: '2026-12-31' });
    expect(withKeptSkills([skill], readKeptEdits(USER), [])[0]).toMatchObject({
      level: 3,
      level_set_at: '2026-12-31',
      items_done: 1,
    });
    const changes = [check('a', false), check('i', true)];
    expect(withKeptItems(items, changes)).toMatchObject([
      { id: 'a', done: false, done_at: null },
      { id: 'i', done: true, done_at: AT },
    ]);
    const open = items.filter((item) => !item.done);
    expect(withKeptOpenItems(open, [check('i', true)])).toEqual([]);
    expect(withKeptOpenItems(open, [])).toBe(open);
  });

  it('shows the cards moved, and the status and the year of a goal', () => {
    keepFields(USER, HADES, { ...HADES.fields, statut: 'fini' });
    const goal = { id: 'g', title: 'Lire', fields: { status: 'open', year: 2027 } };
    keepFields(USER, goal, { status: 'reached', year: 2028 });
    const edits = readKeptEdits(USER);
    const entries = [{ ...HADES, updated_at: '2026-12-01T10:00:00Z' }] as unknown as SpaceEntry[];
    expect(withKeptEntries(entries, edits)[0]).toMatchObject({
      fields: { statut: 'fini', note: 19 },
      updated_at: edits[0]?.at,
    });
    const goals = [
      { id: 'g', title: 'Lire', status: 'open', year: 2027, target_date: '2027-01-31' },
    ] as unknown as GoalSummary[];
    expect(withKeptGoals(goals, edits)[0]).toMatchObject({
      status: 'reached',
      year: 2028,
      target_date: '2027-01-31',
    });

    const place = (entry_id: string, tier: string, rank: number) => ({
      view_id: 'list',
      entry_id,
      tier,
      rank,
    });
    keepPlaces(USER, LIST, [{ entry_id: 'hades', tier: 'a', rank: 0 }], ['zelda']);
    expect(
      withKeptPlacements(
        'list',
        [place('hades', 's', 0), place('zelda', 's', 1), place('tunic', 's', 2)],
        readKeptChanges(USER),
      ),
    ).toEqual([place('tunic', 's', 2), place('hades', 'a', 0)]);
  });

  it('keeps a lesson just seen until the next one is read, or lets it go without a network', () => {
    const lesson = { lesson_id: 'l1', lesson_title: 'Leçon 1', lesson_fields: { duree: 600 } };
    const lessons = [lesson, { ...lesson, lesson_id: 'l9' }] as unknown as NextLesson[];
    keepFields(
      USER,
      { id: 'l1', title: 'Leçon 1', fields: { duree: 600 } },
      { duree: 600, vue: true },
    );
    const edits = readKeptEdits(USER);
    expect(withKeptLessons(lessons, edits, false)[0]?.lesson_fields).toEqual({
      duree: 600,
      vue: true,
    });
    expect(withKeptLessons(lessons, edits, true).map((one) => one.lesson_id)).toEqual(['l9']);
    expect(withKeptLessons(lessons, [], true)).toBe(lessons);
  });
});
