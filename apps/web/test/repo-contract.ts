import type { FieldDef } from '@damdipedia/shared';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { repoErrorCode, type Repo, type TypeSpace } from '../src/data/repo';

export interface TestAccount {
  repo: Repo;
  /** Deletes the account and its data. */
  cleanup?: () => Promise<void>;
}

/** An id that names nothing. */
export const MISSING = '8d4f8c6e-0a6b-4f0e-9f53-2f1f9c1c0b7e';

/** The error code a call ends with, or 'none'. */
export async function codeOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
    return 'none';
  } catch (error) {
    return repoErrorCode(error);
  }
}

function defined<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Expected a value');
  return value;
}

function sortLinks(links: TypeSpace[]): TypeSpace[] {
  return [...links].sort((a, b) =>
    `${a.type_id}${a.space_id}`.localeCompare(`${b.type_id}${b.space_id}`),
  );
}

/**
 * What every Repo does, whatever keeps the data. Runs on the in-memory repo of the screen tests
 * and, given a local Supabase, on the database (test/integration): the screens are tested on the
 * same behaviour as the app's.
 */
export function repoContract(newAccount: () => Promise<TestAccount>) {
  let account: TestAccount | undefined;
  let repo: Repo;

  beforeEach(async () => {
    account = await newAccount();
    repo = account.repo;
  });
  afterEach(async () => {
    await account?.cleanup?.();
    account = undefined;
  });

  function space(name: string) {
    return repo.createSpace({ name, color: 'pink', description: null });
  }
  function type(name: string, fields: FieldDef[] = []) {
    return repo.createType({ name, icon: 'music', fields });
  }

  it('creates spaces after the existing ones, and changes them', async () => {
    const guitar = await repo.createSpace({ name: 'Guitare', color: 'blue', description: 'Folk' });
    const japanese = await space('Japonais');
    expect(guitar).toMatchObject({
      name: 'Guitare',
      color: 'blue',
      description: 'Folk',
      archived_at: null,
    });
    expect(japanese.position).toBeGreaterThan(guitar.position);
    expect((await repo.listSpaces()).map((item) => item.name)).toEqual(['Guitare', 'Japonais']);

    expect(
      await repo.updateSpace(guitar.id, { name: 'Guitare folk', description: null }),
    ).toMatchObject({ name: 'Guitare folk', color: 'blue', description: null });
    expect((await repo.updateSpace(guitar.id, { archived: true })).archived_at).not.toBeNull();
    expect((await repo.updateSpace(guitar.id, { archived: false })).archived_at).toBeNull();
  });

  it('refuses a space without a name, and changes to a missing space', async () => {
    expect(await codeOf(repo.createSpace({ name: '  ', color: null, description: null }))).toBe(
      'invalid',
    );
    const guitar = await space('Guitare');
    expect(await codeOf(repo.updateSpace(guitar.id, { name: '' }))).toBe('invalid');
    expect(await codeOf(repo.updateSpace(MISSING, { name: 'Japonais' }))).toBe('not_found');
    expect(await codeOf(repo.deleteSpace(MISSING))).toBe('not_found');
  });

  it('deletes a space unless an entry, even in the trash, has no other space', async () => {
    const guitar = await space('Guitare');
    const japanese = await space('Japonais');
    const draft = await space('Brouillon');
    const note = await type('Note');
    const shared = await repo.createEntry({ typeId: note.id, spaceIds: [guitar.id, japanese.id] });
    const alone = await repo.createEntry({ typeId: note.id, spaceIds: [japanese.id] });
    await repo.trashEntry(alone);

    await repo.deleteSpace(draft.id);
    expect(await codeOf(repo.deleteSpace(japanese.id))).toBe('space_not_empty');
    await repo.deleteSpace(guitar.id);

    expect((await repo.listSpaces()).map((item) => item.name)).toEqual(['Japonais']);
    expect((await repo.getEntry(shared))?.space_ids).toEqual([japanese.id]);
    expect(await repo.listTypeSpaces()).toEqual([{ type_id: note.id, space_id: japanese.id }]);
  });

  it('lists the system types with the account’s own, and keeps the fields of a type', async () => {
    const fields: FieldDef[] = [
      { key: 'tempo', label: 'Tempo', kind: 'number', unit: 'bpm', min: 20, max: 300 },
      {
        key: 'niveau',
        label: 'Niveau',
        kind: 'select',
        required: true,
        options: [{ value: 'facile', label: 'Facile' }],
      },
    ];
    const song = await type('Morceau', fields);
    expect(song).toMatchObject({ name: 'Morceau', icon: 'music', system_kind: null, fields });

    const types = await repo.listTypes();
    expect(types.flatMap((item) => item.system_kind ?? []).sort()).toEqual([
      'goal',
      'session',
      'skill',
      'source',
      'training',
    ]);
    expect(types.at(-1)?.id).toBe(song.id);

    const changed = await repo.updateType(song.id, { name: 'Chanson', icon: null, fields: [] });
    expect(changed).toMatchObject({ name: 'Chanson', icon: null, fields: [] });
    expect(await codeOf(repo.updateType(song.id, { name: ' ' }))).toBe('invalid');
    expect(await codeOf(repo.updateType(MISSING, { name: 'Jeu' }))).toBe('not_found');
  });

  it('deletes a type only when no entry uses it, and never a system type', async () => {
    const home = await space('Guitare');
    const used = await type('Morceau');
    const unused = await type('Accord');
    await repo.trashEntry(await repo.createEntry({ typeId: used.id, spaceIds: [home.id] }));

    expect(await codeOf(repo.deleteType(used.id))).toBe('type_in_use');
    await repo.deleteType(unused.id);
    const session = defined(
      (await repo.listTypes()).find((item) => item.system_kind === 'session'),
    );
    expect(await codeOf(repo.deleteType(session.id))).toBe('not_found');
    expect(await codeOf(repo.deleteType(MISSING))).toBe('not_found');

    const left = (await repo.listTypes()).filter((item) => item.system_kind === null);
    expect(left.map((item) => item.name)).toEqual(['Morceau']);
  });

  it('sets the types proposed in a space, and only there', async () => {
    const guitar = await space('Guitare');
    const japanese = await space('Japonais');
    const song = await type('Morceau');
    const kanji = await type('Kanji');

    await repo.setSpaceTypes(japanese.id, [kanji.id]);
    await repo.setSpaceTypes(guitar.id, [song.id, kanji.id]);
    await repo.setSpaceTypes(guitar.id, [song.id]);
    expect(sortLinks(await repo.listTypeSpaces())).toEqual(
      sortLinks([
        { type_id: song.id, space_id: guitar.id },
        { type_id: kanji.id, space_id: japanese.id },
      ]),
    );

    await repo.setSpaceTypes(guitar.id, []);
    expect(await repo.listTypeSpaces()).toEqual([{ type_id: kanji.id, space_id: japanese.id }]);
    expect(await codeOf(repo.setSpaceTypes(guitar.id, [MISSING]))).toBe('invalid');
  });

  it('creates an entry in its spaces, and proposes its type there', async () => {
    const guitar = await space('Guitare');
    const japanese = await space('Japonais');
    const song = await type('Morceau');

    const id = await repo.createEntry({
      typeId: song.id,
      spaceIds: [guitar.id, japanese.id, guitar.id],
      title: 'Blackbird',
    });
    const entry = await repo.getEntry(id);
    expect(entry).toMatchObject({
      id,
      type_id: song.id,
      title: 'Blackbird',
      fields: {},
      content: null,
      content_text: '',
      deleted_at: null,
    });
    expect([...(entry?.space_ids ?? [])].sort()).toEqual([guitar.id, japanese.id].sort());
    expect(sortLinks(await repo.listTypeSpaces())).toEqual(
      sortLinks([
        { type_id: song.id, space_id: guitar.id },
        { type_id: song.id, space_id: japanese.id },
      ]),
    );

    const untitled = await repo.createEntry({ typeId: song.id, spaceIds: [guitar.id] });
    expect((await repo.getEntry(untitled))?.title).toBe('');
  });

  it('refuses an entry without a space, or with a missing type or space', async () => {
    const guitar = await space('Guitare');
    const song = await type('Morceau');
    expect(await codeOf(repo.createEntry({ typeId: song.id, spaceIds: [] }))).toBe('needs_a_space');
    expect(await codeOf(repo.createEntry({ typeId: MISSING, spaceIds: [guitar.id] }))).toBe(
      'invalid',
    );
    expect(await codeOf(repo.createEntry({ typeId: song.id, spaceIds: [MISSING] }))).toBe(
      'invalid',
    );
    expect(await repo.listSpaceEntries(guitar.id)).toEqual([]);
  });

  it('changes only what a patch names, and lists recent entries first', async () => {
    const guitar = await space('Guitare');
    const song = await type('Morceau');
    const first = await repo.createEntry({ typeId: song.id, spaceIds: [guitar.id], title: 'A' });
    const second = await repo.createEntry({ typeId: song.id, spaceIds: [guitar.id], title: 'B' });
    const content = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Intro en sol' }] }],
    };

    await repo.updateEntry(first, {
      fields: { capo: 2, styles: ['folk'], appris: true },
      content,
      content_text: 'Intro en sol',
    });
    await repo.updateEntry(first, { title: 'Blackbird' });

    expect(await repo.getEntry(first)).toMatchObject({
      title: 'Blackbird',
      fields: { capo: 2, styles: ['folk'], appris: true },
      content,
      content_text: 'Intro en sol',
    });
    expect((await repo.listSpaceEntries(guitar.id)).map((item) => item.id)).toEqual([
      first,
      second,
    ]);
    expect(await codeOf(repo.updateEntry(MISSING, { title: 'Yesterday' }))).toBe('not_found');
  });

  it('moves an entry between spaces, and always keeps one', async () => {
    const guitar = await space('Guitare');
    const japanese = await space('Japonais');
    const song = await type('Morceau');
    const id = await repo.createEntry({ typeId: song.id, spaceIds: [guitar.id] });

    await repo.setEntrySpaces(id, [guitar.id, japanese.id]);
    expect((await repo.listSpaceEntries(japanese.id)).map((item) => item.id)).toEqual([id]);
    await repo.setEntrySpaces(id, [japanese.id]);
    expect((await repo.getEntry(id))?.space_ids).toEqual([japanese.id]);
    expect(await repo.listSpaceEntries(guitar.id)).toEqual([]);

    expect(await codeOf(repo.setEntrySpaces(id, []))).toBe('needs_a_space');
    expect(await codeOf(repo.setEntrySpaces(id, [MISSING]))).toBe('invalid');
    expect(await codeOf(repo.setEntrySpaces(MISSING, [guitar.id]))).toBe('not_found');
    expect((await repo.getEntry(id))?.space_ids).toEqual([japanese.id]);
  });

  it('puts an entry in the trash: out of the lists, still readable', async () => {
    const guitar = await space('Guitare');
    const song = await type('Morceau');
    const id = await repo.createEntry({
      typeId: song.id,
      spaceIds: [guitar.id],
      title: 'Blackbird',
    });

    await repo.trashEntry(id);
    expect(await repo.listSpaceEntries(guitar.id)).toEqual([]);
    const trashed = await repo.getEntry(id);
    expect(trashed?.title).toBe('Blackbird');
    expect(typeof trashed?.deleted_at).toBe('string');
    expect(await codeOf(repo.trashEntry(MISSING))).toBe('not_found');
  });

  it('reads a missing or malformed entry id as no entry', async () => {
    expect(await repo.getEntry(MISSING)).toBeNull();
    expect(await repo.getEntry('pas-un-identifiant')).toBeNull();
  });
}
