import { createdEntryId, textToDoc, type FieldDef } from '@damdipedia/shared';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { AiFilingInput } from '../src/data/memory-repo';
import { repoErrorCode, type Repo, type TypeSpace } from '../src/data/repo';

export interface TestAccount {
  repo: Repo;
  /** Files a capture as the `api` Worker's Librarian does, for this account. */
  fileWithAi: (input: AiFilingInput) => Promise<string>;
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

const STATUS: FieldDef = {
  key: 'statut',
  label: 'Statut',
  kind: 'status',
  options: [
    { value: 'a_apprendre', label: 'À apprendre' },
    { value: 'en_cours', label: 'En cours' },
    { value: 'appris', label: 'Appris' },
  ],
};
const CAPO: FieldDef = { key: 'capo', label: 'Capo', kind: 'number', min: 0, max: 12 };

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
  let fileWithAi: TestAccount['fileWithAi'];

  beforeEach(async () => {
    account = await newAccount();
    repo = account.repo;
    fileWithAi = account.fileWithAi;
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

  /**
   * A text filed by the Librarian (spec annex A1): Wonderwall is learnt, Hotel California is to
   * learn, and the session mentions both.
   */
  async function fileA1() {
    const guitar = await space('Guitare');
    const song = await type('Morceau', [STATUS, CAPO]);
    const wonderwall = await repo.createEntry({
      typeId: song.id,
      spaceIds: [guitar.id],
      title: 'Wonderwall',
    });
    await repo.updateEntry(wonderwall, { fields: { statut: 'en_cours' } });
    const text = 'Wonderwall en entier, capo 2. Envie d’apprendre Hotel California.';
    const capture = await repo.createCapture(text);
    const ids = {
      update: crypto.randomUUID(),
      creation: crypto.randomUUID(),
      toWonderwall: crypto.randomUUID(),
      toCreation: crypto.randomUUID(),
    };
    const preview = { type_name: 'Morceau', before: {}, note: null };
    const sessionId = await fileWithAi({
      captureId: capture.id,
      rawText: text,
      session: {
        space_id: guitar.id,
        date: '2026-12-13',
        duration_min: 45,
        content: textToDoc('Wonderwall en entier.'),
        content_text: 'Wonderwall en entier.',
      },
      proposals: [
        {
          id: ids.update,
          op: 'update_entry',
          target_entry_id: wonderwall,
          payload: { fields: { statut: 'appris', capo: 2 } },
          preview: {
            ...preview,
            title: 'Wonderwall',
            fields: [STATUS, CAPO],
            before: { statut: 'en_cours' },
          },
          reason: 'Tu la joues en entier.',
          quote: 'Wonderwall en entier',
        },
        {
          id: ids.creation,
          op: 'create_entry',
          target_entry_id: null,
          payload: {
            type_id: song.id,
            space_ids: [guitar.id],
            title: 'Hotel California',
            fields: { statut: 'a_apprendre' },
            content: textToDoc('Envie de l’apprendre.'),
            content_text: 'Envie de l’apprendre.',
          },
          preview: {
            ...preview,
            title: 'Hotel California',
            fields: [STATUS],
            note: 'Envie de l’apprendre.',
          },
          reason: 'Un morceau à apprendre.',
          quote: null,
        },
        {
          id: ids.toWonderwall,
          op: 'link',
          target_entry_id: wonderwall,
          payload: { from: { session: true }, to: { entry_id: wonderwall }, kind: 'mentions' },
          preview: { ...preview, title: 'Wonderwall', fields: [] },
          reason: '',
          quote: null,
        },
        {
          id: ids.toCreation,
          op: 'link',
          target_entry_id: null,
          payload: { from: { session: true }, to: { proposal_id: ids.creation }, kind: 'mentions' },
          preview: { ...preview, title: 'Hotel California', fields: [] },
          reason: '',
          quote: null,
        },
      ],
    });
    return { guitar, song, wonderwall, text, captureId: capture.id, sessionId, ...ids };
  }

  async function fieldsOf(id: string) {
    return (await repo.getEntry(id))?.fields;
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

  it('creates a space with its types in one go, or nothing', async () => {
    const japanese = await space('Japonais');
    const song = await type('Morceau', [STATUS]);
    const session = defined(
      (await repo.listTypes()).find((item) => item.system_kind === 'session'),
    );

    const guitar = await repo.createSpaceWithTypes({
      space: { name: 'Guitare', color: 'blue', description: 'Folk' },
      types: [
        { name: 'Exercice', icon: 'dumbbell', fields: [CAPO] },
        { name: 'Accord', icon: null, fields: [] },
      ],
      typeIds: [song.id, session.id, MISSING],
    });
    expect(guitar).toMatchObject({
      name: 'Guitare',
      color: 'blue',
      description: 'Folk',
      archived_at: null,
    });
    expect(guitar.position).toBeGreaterThan(japanese.position);

    const types = await repo.listTypes();
    expect(types.slice(-2)).toMatchObject([
      { name: 'Exercice', icon: 'dumbbell', system_kind: null, fields: [CAPO] },
      { name: 'Accord', icon: null, system_kind: null, fields: [] },
    ]);
    const [exercise, chord] = types.slice(-2).map((item) => item.id);
    // The session type keeps its own screens, and an unknown id is left out.
    expect(
      sortLinks((await repo.listTypeSpaces()).filter((link) => link.space_id === guitar.id)),
    ).toEqual(
      sortLinks(
        [song.id, defined(exercise), defined(chord)].map((typeId) => ({
          type_id: typeId,
          space_id: guitar.id,
        })),
      ),
    );

    expect(
      await codeOf(
        repo.createSpaceWithTypes({
          space: { name: 'Jeux', color: null, description: null },
          types: [
            { name: 'Jeu', icon: null, fields: [] },
            { name: ' ', icon: null, fields: [] },
          ],
          typeIds: [song.id],
        }),
      ),
    ).toBe('invalid');
    expect((await repo.listSpaces()).map((item) => item.name)).toEqual(['Japonais', 'Guitare']);
    expect((await repo.listTypes()).some((item) => item.name === 'Jeu')).toBe(false);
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

  it('keeps a capture as typed, changes it until it is filed, and discards it', async () => {
    const first = await repo.createCapture('  Séance de 45 min.\n');
    expect(first).toMatchObject({
      raw_text: '  Séance de 45 min.\n',
      status: 'new',
      mode: 'manual',
      session_entry_id: null,
    });
    const changed = await repo.updateCaptureText(first.id, 'Séance de 50 min.');
    expect(changed.raw_text).toBe('Séance de 50 min.');
    expect(await codeOf(repo.createCapture(' \n '))).toBe('invalid');

    const second = await repo.createCapture('Japonais');
    expect((await repo.listPendingCaptures()).map((capture) => capture.id)).toEqual([
      second.id,
      first.id,
    ]);

    await repo.discardCapture(second.id);
    expect((await repo.listPendingCaptures()).map((capture) => capture.id)).toEqual([first.id]);
    expect(await codeOf(repo.discardCapture(second.id))).toBe('not_found');
    expect(await codeOf(repo.updateCaptureText(second.id, 'Autre'))).toBe('not_found');
    expect(await codeOf(repo.updateCaptureText(MISSING, 'Autre'))).toBe('not_found');
    expect(await codeOf(repo.discardCapture(MISSING))).toBe('not_found');
  });

  it('files a capture as a session of a space, and undoes it', async () => {
    const guitar = await space('Guitare');
    const text = '  Séance de 45 min.\r\n\r\nWonderwall en entier.  \n';
    const capture = await repo.createCapture(text);

    const sessionId = await repo.fileCaptureAsSession(capture.id, {
      spaceId: guitar.id,
      date: '2026-12-13',
    });
    const sessionType = (await repo.listTypes()).find((item) => item.system_kind === 'session');
    expect(await repo.getEntry(sessionId)).toMatchObject({
      type_id: sessionType?.id,
      title: '',
      fields: { date: '2026-12-13' },
      content: textToDoc(text),
      content_text: 'Séance de 45 min.\nWonderwall en entier.',
      space_ids: [guitar.id],
    });
    expect(await repo.listPendingCaptures()).toEqual([]);
    const [session] = await repo.listSessions();
    expect(session).toMatchObject({
      id: sessionId,
      date: '2026-12-13',
      duration_min: null,
      content_text: 'Séance de 45 min.\nWonderwall en entier.',
      space_ids: [guitar.id],
    });
    // A session is in the journal, not among the space's entries.
    expect(await repo.listSpaceEntries(guitar.id)).toEqual([]);

    expect(
      await codeOf(
        repo.fileCaptureAsSession(capture.id, { spaceId: guitar.id, date: '2026-12-13' }),
      ),
    ).toBe('capture_filed');
    expect(await codeOf(repo.updateCaptureText(capture.id, 'Autre'))).toBe('not_found');

    await repo.unfileCapture(capture.id);
    expect(await repo.listPendingCaptures()).toMatchObject([
      { id: capture.id, raw_text: text, status: 'new', session_entry_id: null },
    ]);
    expect(await repo.getEntry(sessionId)).toBeNull();
    expect(await repo.listSessions()).toEqual([]);
    expect(await codeOf(repo.unfileCapture(capture.id))).toBe('invalid');
  });

  it('refuses to file a capture in a missing space, or a missing capture', async () => {
    const guitar = await space('Guitare');
    const capture = await repo.createCapture('Séance');

    expect(
      await codeOf(repo.fileCaptureAsSession(capture.id, { spaceId: MISSING, date: '2026-12-13' })),
    ).toBe('invalid');
    expect((await repo.listPendingCaptures()).map((item) => item.id)).toEqual([capture.id]);
    expect(await repo.listSessions()).toEqual([]);
    expect(
      await codeOf(repo.fileCaptureAsSession(MISSING, { spaceId: guitar.id, date: '2026-12-13' })),
    ).toBe('not_found');
    expect(await codeOf(repo.unfileCapture(MISSING))).toBe('not_found');
  });

  it('lists sessions by day, the most recent first, with their duration', async () => {
    const guitar = await space('Guitare');
    const japanese = await space('Japonais');
    const file = async (text: string, spaceId: string, date: string) =>
      repo.fileCaptureAsSession((await repo.createCapture(text)).id, { spaceId, date });

    const older = await file('Accords', guitar.id, '2026-12-12');
    const kana = await file('Kana', japanese.id, '2026-12-13');
    const latest = await file('Wonderwall', guitar.id, '2026-12-13');
    await repo.updateEntry(latest, { fields: { date: '2026-12-13', duration_min: 45 } });

    const sessions = await repo.listSessions();
    expect(sessions.map((item) => item.id)).toEqual([latest, kana, older]);
    expect(sessions[0]?.duration_min).toBe(45);

    await repo.trashEntry(kana);
    expect((await repo.listSessions()).map((item) => item.id)).toEqual([latest, older]);
  });

  it('files with the AI: the session at once, and proposals waiting to be decided', async () => {
    const filed = await fileA1();

    expect(await repo.getEntry(filed.sessionId)).toMatchObject({
      title: '',
      fields: { date: '2026-12-13', duration_min: 45 },
      content: textToDoc('Wonderwall en entier.'),
      content_text: 'Wonderwall en entier.',
      raw_text: filed.text,
      space_ids: [filed.guitar.id],
    });
    expect(await repo.listPendingCaptures()).toMatchObject([
      { id: filed.captureId, status: 'proposed', mode: 'ai', session_entry_id: filed.sessionId },
    ]);
    const proposals = await repo.listProposals(filed.captureId);
    expect(proposals.map((item) => [item.id, item.op, item.status, item.position])).toEqual([
      [filed.update, 'update_entry', 'pending', 1],
      [filed.creation, 'create_entry', 'pending', 2],
      [filed.toWonderwall, 'link', 'pending', 3],
      [filed.toCreation, 'link', 'pending', 4],
    ]);
    expect(proposals[0]).toMatchObject({
      capture_id: filed.captureId,
      target_entry_id: filed.wonderwall,
      payload: { fields: { statut: 'appris', capo: 2 } },
      preview: {
        title: 'Wonderwall',
        type_name: 'Morceau',
        fields: [STATUS, CAPO],
        before: { statut: 'en_cours' },
        note: null,
      },
      reason: 'Tu la joues en entier.',
      quote: 'Wonderwall en entier',
      result: null,
    });
    expect(await repo.listProposals(MISSING)).toEqual([]);

    // Nothing changes before it is decided, and the text stays as told.
    expect(await fieldsOf(filed.wonderwall)).toEqual({ statut: 'en_cours' });
    expect(await repo.listSpaceEntries(filed.guitar.id)).toHaveLength(1);
    expect(await codeOf(repo.updateCaptureText(filed.captureId, 'Autre'))).toBe('not_found');
    expect(await codeOf(repo.discardCapture(filed.captureId))).toBe('not_found');
    expect(
      await codeOf(
        repo.fileCaptureAsSession(filed.captureId, {
          spaceId: filed.guitar.id,
          date: '2026-12-13',
        }),
      ),
    ).toBe('capture_filed');
    expect(await codeOf(repo.undoDecisions(filed.captureId))).toBe('invalid');

    // Unfiled before deciding: the session and the proposals go.
    await repo.unfileCapture(filed.captureId);
    expect(await repo.getEntry(filed.sessionId)).toBeNull();
    expect(await repo.listProposals(filed.captureId)).toEqual([]);
    expect(await repo.listPendingCaptures()).toMatchObject([
      { id: filed.captureId, raw_text: filed.text, status: 'new', session_entry_id: null },
    ]);
  });

  it('applies the proposals accepted, with the changes made, and undoes them', async () => {
    const filed = await fileA1();
    const all = [filed.update, filed.creation, filed.toWonderwall, filed.toCreation];
    await repo.decideProposals(filed.captureId, all, {
      [filed.update]: { fields: { capo: 3 } },
      [filed.creation]: { title: 'Hotel California (live)' },
    });

    expect(await fieldsOf(filed.wonderwall)).toEqual({ statut: 'appris', capo: 3 });
    const proposals = await repo.listProposals(filed.captureId);
    expect(proposals.map((item) => item.status)).toEqual([
      'applied',
      'applied',
      'applied',
      'applied',
    ]);
    expect(proposals[0]?.payload).toEqual({ fields: { statut: 'appris', capo: 3 } });
    const created = createdEntryId(defined(proposals[1])) ?? MISSING;
    expect(await repo.getEntry(created)).toMatchObject({
      type_id: filed.song.id,
      title: 'Hotel California (live)',
      fields: { statut: 'a_apprendre' },
      content_text: 'Envie de l’apprendre.',
      raw_text: null,
      space_ids: [filed.guitar.id],
    });
    expect(await repo.listPendingCaptures()).toEqual([]);
    expect(await codeOf(repo.decideProposals(filed.captureId, all, {}))).toBe('capture_filed');

    // Undone: everything is back as before, and the proposals wait again.
    await repo.undoDecisions(filed.captureId);
    expect(await fieldsOf(filed.wonderwall)).toEqual({ statut: 'en_cours' });
    expect(await repo.getEntry(created)).toBeNull();
    expect(
      (await repo.listProposals(filed.captureId)).map((item) => [item.status, item.result]),
    ).toEqual(all.map(() => ['pending', null]));
    expect(await repo.listPendingCaptures()).toMatchObject([
      { id: filed.captureId, status: 'proposed', session_entry_id: filed.sessionId },
    ]);
  });

  it('rejects what is not accepted, with the links to it, then unfiles the capture', async () => {
    const filed = await fileA1();
    await repo.decideProposals(filed.captureId, [filed.toWonderwall, filed.toCreation], {});

    expect((await repo.listProposals(filed.captureId)).map((item) => item.status)).toEqual([
      'rejected',
      'rejected',
      'applied',
      // Its entry is not created: there is nothing to link.
      'rejected',
    ]);
    expect(await fieldsOf(filed.wonderwall)).toEqual({ statut: 'en_cours' });
    expect((await repo.listSpaceEntries(filed.guitar.id)).map((entry) => entry.title)).toEqual([
      'Wonderwall',
    ]);
    expect((await repo.listSessions()).map((session) => session.id)).toEqual([filed.sessionId]);

    await repo.unfileCapture(filed.captureId);
    expect(await repo.getEntry(filed.sessionId)).toBeNull();
    expect(await repo.listProposals(filed.captureId)).toEqual([]);
    expect(await repo.listPendingCaptures()).toMatchObject([
      { id: filed.captureId, status: 'new', mode: 'manual', session_entry_id: null },
    ]);
    // Filed again, by hand this time.
    await repo.fileCaptureAsSession(filed.captureId, {
      spaceId: filed.guitar.id,
      date: '2026-12-13',
    });
    expect(await repo.listPendingCaptures()).toEqual([]);
    expect(await codeOf(repo.decideProposals(MISSING, [], {}))).toBe('not_found');
    expect(await codeOf(repo.undoDecisions(MISSING))).toBe('not_found');
  });
}
