import {
  type AiAction,
  type AiActionDraft,
  createdEntryId,
  docBlocks,
  EMPTY_VIEW_CONFIG,
  newWidget,
  planExport,
  readDays,
  templateDoc,
  textToDoc,
  type EntryAiResponse,
  type FieldDef,
  type GithubAccount,
  type ViewConfig,
  type ProposalInput,
  type TrainingCitation,
} from '@damdipedia/shared';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { AiFilingInput, EntryProposalsInput } from '../src/data/memory-repo';
import { MARK_END, MARK_START, repoErrorCode, type Repo, type TypeSpace } from '../src/data/repo';
import { localDay } from '../src/lib/dates';

export interface TestAccount {
  repo: Repo;
  /** Files a capture as the `api` Worker's Librarian does, for this account. */
  fileWithAi: (input: AiFilingInput) => Promise<string>;
  /** Stores what Étoffer or a rewrite proposes for an entry, as the `api` Worker does. */
  storeEntryProposals: (input: EntryProposalsInput) => Promise<EntryAiResponse>;
  /** Keeps a GitHub account, its token sealed, as the `api` Worker does (step 10). */
  keepGithubAccount: (account: GithubAccount) => Promise<void>;
  /** Deletes the account and its data. */
  cleanup?: () => Promise<void>;
}

/** An id that names nothing. */
export const MISSING = '8d4f8c6e-0a6b-4f0e-9f53-2f1f9c1c0b7e';

/** The error code a call ends with, or 'none'. */
function draftOf(action: AiAction): AiActionDraft {
  return {
    name: action.name,
    instruction: action.instruction,
    type_id: action.type_id,
    space_id: action.space_id,
    knowledge: action.knowledge,
    output: action.output,
    result_type_id: action.result_type_id,
    target: action.target,
    period_days: action.period_days,
  };
}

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
  let storeEntryProposals: TestAccount['storeEntryProposals'];

  beforeEach(async () => {
    account = await newAccount();
    repo = account.repo;
    fileWithAi = account.fileWithAi;
    storeEntryProposals = account.storeEntryProposals;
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
  async function fileA1(date = '2026-12-13') {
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
        date,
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

  it('keeps the link from a space to its Gemini Notebook, an https address', async () => {
    const japanese = await space('Japonais');
    expect(japanese.notebook_url).toBeNull();
    const url = 'https://notebooklm.google.com/notebook/abc-123';
    expect(await repo.updateSpace(japanese.id, { notebook_url: url })).toMatchObject({
      name: 'Japonais',
      notebook_url: url,
    });
    expect((await repo.listSpaces())[0]?.notebook_url).toBe(url);
    for (const bad of ['http://notebooklm.google.com/x', 'https://a b', 'notebooklm']) {
      expect(await codeOf(repo.updateSpace(japanese.id, { notebook_url: bad }))).toBe('invalid');
    }
    expect((await repo.updateSpace(japanese.id, { notebook_url: null })).notebook_url).toBeNull();
  });

  it('keeps the training formats of a space, in order, and refuses an unknown one', async () => {
    const guitar = await space('Guitare');
    expect(guitar.training_formats).toEqual([]);
    expect(
      (await repo.updateSpace(guitar.id, { training_formats: ['practical', 'mcq'] }))
        .training_formats,
    ).toEqual(['practical', 'mcq']);
    expect((await repo.listSpaces())[0]?.training_formats).toEqual(['practical', 'mcq']);
    expect(await codeOf(repo.updateSpace(guitar.id, { training_formats: ['dance'] }))).toBe(
      'invalid',
    );
    const created = await repo.createSpaceWithTypes({
      space: {
        name: 'Japonais',
        color: null,
        description: null,
        training_formats: ['flashcard', 'mcq', 'flashcard'],
      },
      types: [],
      typeIds: [],
      views: [],
    });
    expect(created.training_formats).toEqual(['flashcard', 'mcq']);
  });

  it('keeps the view a space opens on, and forgets it (plan, line 56)', async () => {
    const games = await space('Jeux');
    expect(games.default_view_id).toBeNull();
    const view = await repo.createView({
      spaceId: games.id,
      typeId: null,
      name: 'En cours',
      layout: 'table',
      config: EMPTY_VIEW_CONFIG,
    });
    expect((await repo.setDefaultView(games.id, view.id)).default_view_id).toBe(view.id);
    expect((await repo.listSpaces())[0]?.default_view_id).toBe(view.id);
    // Changing the space keeps it.
    expect((await repo.updateSpace(games.id, { name: 'Jeux vidéo' })).default_view_id).toBe(
      view.id,
    );
    expect((await repo.setDefaultView(games.id, null)).default_view_id).toBeNull();
    expect((await repo.listSpaces())[0]?.default_view_id).toBeNull();
    expect(await codeOf(repo.setDefaultView(MISSING, view.id))).toBe('not_found');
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

    const exerciseId = crypto.randomUUID();
    const chordId = crypto.randomUUID();
    const pick = {
      key: 'accord',
      label: 'Accord',
      kind: 'entry_ref',
      ref_type_id: chordId,
    } as const;
    const byStatus = {
      sort: null,
      filters: [{ key: 'statut', op: 'is', value: ['appris'] }],
      group_by: 'statut',
      hidden: ['$created'],
      cover: null,
    } satisfies ViewConfig;
    const guitar = await repo.createSpaceWithTypes({
      space: { name: 'Guitare', color: 'blue', description: 'Folk' },
      types: [
        { id: exerciseId, name: 'Exercice', icon: 'dumbbell', fields: [CAPO, pick] },
        { id: chordId, name: 'Accord', icon: null, fields: [] },
      ],
      typeIds: [song.id, session.id, MISSING],
      views: [
        { typeId: exerciseId, name: ' Exercices ', layout: 'table', config: EMPTY_VIEW_CONFIG },
        { typeId: song.id, name: 'Appris', layout: 'gallery', config: byStatus },
      ],
    });
    expect(guitar).toMatchObject({
      name: 'Guitare',
      color: 'blue',
      description: 'Folk',
      archived_at: null,
    });
    expect(guitar.position).toBeGreaterThan(japanese.position);

    const types = await repo.listTypes();
    // The types take the ids the app chose: a field of one links to the other.
    expect(types.slice(-2)).toMatchObject([
      {
        id: exerciseId,
        name: 'Exercice',
        icon: 'dumbbell',
        system_kind: null,
        fields: [CAPO, pick],
      },
      { id: chordId, name: 'Accord', icon: null, system_kind: null, fields: [] },
    ]);
    const [exercise, chord] = [exerciseId, chordId];
    expect(
      (await repo.listViews(guitar.id)).map(({ name, layout, type_id, config }) => ({
        name,
        layout,
        type_id,
        config,
      })),
    ).toEqual([
      { name: 'Exercices', layout: 'table', type_id: exerciseId, config: EMPTY_VIEW_CONFIG },
      { name: 'Appris', layout: 'gallery', type_id: song.id, config: byStatus },
    ]);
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
            { id: crypto.randomUUID(), name: 'Jeu', icon: null, fields: [] },
            { id: crypto.randomUUID(), name: ' ', icon: null, fields: [] },
          ],
          typeIds: [song.id],
          views: [],
        }),
      ),
    ).toBe('invalid');
    // A view shows a type of its space only.
    expect(
      await codeOf(
        repo.createSpaceWithTypes({
          space: { name: 'Jeux', color: null, description: null },
          types: [{ id: crypto.randomUUID(), name: 'Jeu', icon: null, fields: [] }],
          typeIds: [],
          views: [
            { typeId: song.id, name: 'Morceaux', layout: 'table', config: EMPTY_VIEW_CONFIG },
          ],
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

  it('reads the GitHub account without its token, and forgets it (step 10)', async () => {
    expect(await repo.getGithubAccount()).toBeNull();
    await account?.keepGithubAccount({ login: 'damien', expires_at: '2027-12-28T10:00:00.000Z' });
    const linked = await repo.getGithubAccount();
    expect(linked).toMatchObject({ login: 'damien' });
    expect(Date.parse(linked?.expires_at ?? '')).toBe(Date.parse('2027-12-28T10:00:00.000Z'));
    expect(Number.isNaN(Date.parse(linked?.updated_at ?? ''))).toBe(false);
    expect(Object.keys(linked ?? {}).sort()).toEqual(['expires_at', 'login', 'updated_at']);
    await repo.removeGithubAccount();
    expect(await repo.getGithubAccount()).toBeNull();
    await repo.removeGithubAccount();
  });

  it('creates a capture kept offline once, under the id the app chose', async () => {
    const id = crypto.randomUUID();
    const sent = await repo.createCapture('Gammes dans le métro', id);
    expect(sent).toMatchObject({ id, raw_text: 'Gammes dans le métro', status: 'new' });
    // Sent again: its first answer was lost on the way.
    expect((await repo.createCapture('Gammes dans le métro', id)).id).toBe(id);
    expect((await repo.listPendingCaptures()).filter((capture) => capture.id === id)).toHaveLength(
      1,
    );
  });

  it('keeps the photos and files of a capture, with its session once filed (step 12)', async () => {
    const japanese = await space('Japonais');
    const photo = {
      id: crypto.randomUUID(),
      name: 'Cahier.jpg',
      mime: 'image/jpeg',
      size_bytes: 4,
      kind: 'image',
    } as const;
    const notes = {
      id: crypto.randomUUID(),
      name: 'Notes.txt',
      mime: 'text/plain',
      size_bytes: 8,
      kind: 'txt',
    } as const;

    // A photo alone is enough to tell something; nothing at all is not.
    expect(await codeOf(repo.createCapture('', crypto.randomUUID()))).toBe('invalid');
    const capture = await repo.createCapture('', crypto.randomUUID(), [photo]);
    expect(capture).toMatchObject({ raw_text: '', status: 'new' });
    // Its content not sent yet, it is not shown.
    expect(await repo.listCaptureFiles([capture.id])).toEqual([]);
    await repo.storeCaptureFile(photo, new Blob(['jpeg'], { type: 'image/jpeg' }));
    // Sent again, its first answer lost on the way: kept as it was.
    await repo.storeCaptureFile(photo, new Blob(['jpeg'], { type: 'image/jpeg' }));
    expect(await repo.listCaptureFiles([capture.id])).toMatchObject([
      { id: photo.id, capture_id: capture.id, entry_id: null, name: 'Cahier.jpg', kind: 'image' },
    ]);
    expect((await repo.fileUrls([photo.id]))[photo.id]).toMatch(/^https?:\/\//);

    // Filed by hand: a session without text, its photo with it, shown in the journal.
    const sessionId = await repo.fileCaptureAsSession(capture.id, {
      spaceId: japanese.id,
      date: '2026-12-29',
    });
    expect(await repo.getEntry(sessionId)).toMatchObject({ content: null, content_text: '' });
    expect((await repo.listEntryFiles(sessionId)).map((file) => file.id)).toEqual([photo.id]);
    expect(await repo.listCaptureFiles([capture.id])).toMatchObject([{ entry_id: sessionId }]);
    expect(await repo.listSessions()).toMatchObject([{ id: sessionId, picture_id: photo.id }]);

    // Undone: the photo comes back to the capture, nothing is lost.
    await repo.unfileCapture(capture.id);
    expect(await repo.listCaptureFiles([capture.id])).toMatchObject([{ entry_id: null }]);
    expect(await repo.cleanUpFiles()).toBe(0);

    // A text and another file joined; the photo joined again is not doubled.
    await repo.updateCaptureText(capture.id, 'Kana', [photo, notes]);
    await repo.storeCaptureFile(notes, new Blob(['Hiragana'], { type: 'text/plain' }));
    expect((await repo.listCaptureFiles([capture.id])).map((file) => file.name)).toEqual([
      'Cahier.jpg',
      'Notes.txt',
    ]);

    // Thrown away, the capture takes them with it.
    await repo.discardCapture(capture.id);
    expect(await repo.listCaptureFiles([capture.id])).toEqual([]);
  });

  it('joins 10 files to a capture at most', async () => {
    const photos = Array.from({ length: 11 }, (_, index) => ({
      id: crypto.randomUUID(),
      name: `Page ${index + 1}.jpg`,
      mime: 'image/jpeg',
      size_bytes: 4,
      kind: 'image' as const,
    }));
    expect(await codeOf(repo.createCapture('Kana', crypto.randomUUID(), photos))).toBe('invalid');
    expect(await repo.listPendingCaptures()).toEqual([]);
    const capture = await repo.createCapture('Kana', crypto.randomUUID(), photos.slice(0, 10));
    expect(await codeOf(repo.updateCaptureText(capture.id, 'Kana', photos.slice(10)))).toBe(
      'invalid',
    );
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

  it('files the session of an app: its type proposed, validated, undone, then used (plan, line 54)', async () => {
    const sport = await space('Sport');
    const text = 'Séance du soir\nTractions\nSérie 1: 8 répétitions\n@app';
    const capture = await repo.createCapture(text);
    const proposalId = crypto.randomUUID();
    const volume: FieldDef = { key: 'volume', label: 'Volume', kind: 'number', unit: 'kg' };
    const sessionId = await fileWithAi({
      captureId: capture.id,
      rawText: text,
      session: {
        space_id: sport.id,
        date: '2026-12-29',
        duration_min: 50,
        content: textToDoc('Tractions.'),
        content_text: 'Tractions.',
      },
      proposals: [
        {
          id: proposalId,
          op: 'create_type',
          target_entry_id: null,
          payload: {
            app: 'Hevy',
            title: 'Séance Hevy',
            field_defs: [volume],
            template: templateDoc([
              {
                kind: 'table',
                config: {
                  title: 'Exercices',
                  columns: [{ id: 'exercice', label: 'Exercice', kind: 'text', unit: null }],
                },
                data: { rows: [] },
              },
            ]),
            fields: { volume: 640 },
            session_title: 'Séance du soir',
          },
          preview: {
            title: 'Séance Hevy',
            type_name: null,
            fields: [volume],
            before: {},
            note: 'Tableau « Exercices » : Exercice.',
          },
          reason: 'Le texte vient de Hevy.',
          quote: '@app',
        },
      ],
    });
    const defaultType = (await repo.getEntry(sessionId))?.type_id;
    expect((await repo.listProposals(capture.id)).map((item) => item.status)).toEqual(['pending']);

    await repo.decideProposals(capture.id, [proposalId], {
      [proposalId]: { title: 'Muscu (Hevy)', fields: { volume: 650 } },
    });
    const appType = (await repo.listTypes()).find((item) => item.app === 'Hevy');
    expect(appType).toMatchObject({ name: 'Muscu (Hevy)', system_kind: 'session' });
    expect(appType?.fields.map((field) => field.key)).toEqual([
      'date',
      'duration_min',
      'difficulties',
      'volume',
    ]);
    expect(docBlocks(appType?.template)).toHaveLength(1);
    expect(await repo.getEntry(sessionId)).toMatchObject({
      type_id: appType?.id,
      title: 'Séance du soir',
      fields: { date: '2026-12-29', duration_min: 50, volume: 650 },
    });
    // Still a session: the journal lists it.
    expect((await repo.listSessions()).map((session) => session.id)).toEqual([sessionId]);

    // Undone: the session is back as it was, and the type made for it is gone.
    await repo.undoDecisions(capture.id);
    expect(await repo.getEntry(sessionId)).toMatchObject({
      type_id: defaultType,
      title: '',
      fields: { date: '2026-12-29', duration_min: 50 },
    });
    expect((await repo.listTypes()).some((item) => item.app !== null)).toBe(false);

    // Validated again, then the next session of the app is filed with its type at once.
    await repo.decideProposals(capture.id, [proposalId], {});
    const hevy = (await repo.listTypes()).find((item) => item.app === 'Hevy');
    const next = await repo.createCapture('Séance du matin');
    const nextId = await fileWithAi({
      captureId: next.id,
      rawText: 'Séance du matin',
      session: {
        space_id: sport.id,
        date: '2026-12-30',
        duration_min: null,
        content: textToDoc('Curl.'),
        content_text: 'Curl.',
        type_id: hevy?.id,
        title: 'Séance du matin',
        fields: { volume: 900, date: '2020-01-01' },
      },
      proposals: [],
    });
    expect(await repo.getEntry(nextId)).toMatchObject({
      type_id: hevy?.id,
      title: 'Séance du matin',
      fields: { date: '2026-12-30', volume: 900 },
    });
    expect(await repo.listPendingCaptures()).toEqual([]);
  });

  it('keeps the AI profile and the settings, each part on its own', async () => {
    expect(await repo.getAiProfileNotes()).toBe('');
    await repo.saveAiProfileNotes('Guitare folk depuis deux ans.');
    expect(await repo.getAiProfileNotes()).toBe('Guitare folk depuis deux ans.');
    expect(await codeOf(repo.saveAiProfileNotes('x'.repeat(1001)))).toBe('invalid');

    const defaults = await repo.getAiSettings();
    expect(defaults).toEqual({
      validation: {
        create_entry: 'confirm',
        update_entry: 'confirm',
        link: 'confirm',
        rewrite_entry: {},
      },
      ai: { enrich_off: [] },
    });
    const validation = {
      ...defaults.validation,
      update_entry: 'auto' as const,
      rewrite_entry: { [MISSING]: 'auto' as const },
    };
    await repo.saveAiSettings({ validation });
    await repo.saveAiSettings({ ai: { enrich_off: [MISSING] } });
    expect(await repo.getAiSettings()).toEqual({ validation, ai: { enrich_off: [MISSING] } });
  });

  it('files with the AI as the settings allow: the rest waits, and all of it can be undone', async () => {
    const policy = (await repo.getAiSettings()).validation;
    await repo.saveAiSettings({ validation: { ...policy, update_entry: 'auto', link: 'auto' } });
    const filed = await fileA1();

    // The change and the link to an existing entry are done; the creation and its link wait.
    expect(
      (await repo.listProposals(filed.captureId)).map((item) => [item.id, item.status]),
    ).toEqual([
      [filed.update, 'applied'],
      [filed.creation, 'pending'],
      [filed.toWonderwall, 'applied'],
      [filed.toCreation, 'pending'],
    ]);
    expect(await fieldsOf(filed.wonderwall)).toEqual({ statut: 'appris', capo: 2 });
    expect((await repo.listEntryLinks(filed.wonderwall)).map((link) => link.entry_id)).toEqual([
      filed.sessionId,
    ]);
    expect(await repo.listPendingCaptures()).toMatchObject([
      { id: filed.captureId, status: 'proposed' },
    ]);

    // Deciding the rest; undoing brings everything back to wait, the automatic part too.
    await repo.decideProposals(filed.captureId, [filed.creation, filed.toCreation], {});
    await repo.undoDecisions(filed.captureId);
    expect(await fieldsOf(filed.wonderwall)).toEqual({ statut: 'en_cours' });
    expect(await repo.listEntryLinks(filed.wonderwall)).toEqual([]);
    expect(
      (await repo.listProposals(filed.captureId)).every((item) => item.status === 'pending'),
    ).toBe(true);
  });

  it('files with the AI at once when the settings let it do everything', async () => {
    await repo.saveAiSettings({
      validation: { create_entry: 'auto', update_entry: 'auto', link: 'auto', rewrite_entry: {} },
    });
    const filed = await fileA1();
    expect((await repo.listProposals(filed.captureId)).map((item) => item.status)).toEqual([
      'applied',
      'applied',
      'applied',
      'applied',
    ]);
    expect(await repo.listPendingCaptures()).toEqual([]);
    expect((await repo.listSpaceEntries(filed.guitar.id)).map((entry) => entry.title)).toContain(
      'Hotel California',
    );
  });

  /** Wonderwall to complete, and Hotel California to link it to. */
  async function songs() {
    const guitar = await space('Guitare');
    const song = await type('Morceau', [STATUS, CAPO]);
    const wonderwall = await repo.createEntry({
      typeId: song.id,
      spaceIds: [guitar.id],
      title: 'Wonderwall',
    });
    await repo.updateEntry(wonderwall, {
      fields: { statut: 'en_cours' },
      content: textToDoc('jouer avec capo 2'),
      content_text: 'jouer avec capo 2',
    });
    const hotel = await repo.createEntry({
      typeId: song.id,
      spaceIds: [guitar.id],
      title: 'Hotel California',
    });
    return { guitar, song, wonderwall, hotel };
  }

  function enrichProposals(entryId: string, hotel: string): ProposalInput[] {
    const preview = { title: 'Wonderwall', type_name: 'Morceau', before: {}, note: null };
    return [
      {
        id: crypto.randomUUID(),
        op: 'update_entry',
        target_entry_id: entryId,
        payload: { fields: { capo: 2 }, only_empty: true },
        preview: { ...preview, fields: [CAPO] },
        reason: 'Tu l’as noté.',
        quote: 'capo 2',
      },
      {
        id: crypto.randomUUID(),
        op: 'update_entry',
        target_entry_id: entryId,
        payload: { fields: { statut: 'appris' }, only_empty: true },
        preview: { ...preview, fields: [STATUS] },
        reason: '',
        quote: null,
      },
      {
        id: crypto.randomUUID(),
        op: 'link',
        target_entry_id: hotel,
        payload: {
          from: { entry_id: entryId },
          to: { entry_id: hotel },
          kind: 'related_to',
        },
        preview: { ...preview, title: 'Hotel California', fields: [] },
        reason: 'Même accordage.',
        quote: null,
      },
    ];
  }

  it('enriches an entry: empty fields only, a link both ways, and undoes it', async () => {
    const { wonderwall, hotel } = await songs();
    const stored = await storeEntryProposals({
      entryId: wonderwall,
      kind: 'enrich',
      proposals: enrichProposals(wonderwall, hotel),
    });
    expect(stored).toMatchObject({ applied: 0, pending: 3 });
    const waiting = await repo.listEntryProposals(wonderwall);
    expect(waiting.map((item) => item.id)).toEqual(stored.ids);
    expect(waiting[0]).toMatchObject({ capture_id: null, subject_entry_id: wonderwall });

    // Asked again: the new proposals replace those still waiting.
    const again = await storeEntryProposals({
      entryId: wonderwall,
      kind: 'enrich',
      proposals: enrichProposals(wonderwall, hotel),
    });
    expect((await repo.listEntryProposals(wonderwall)).map((item) => item.id)).toEqual(again.ids);

    await repo.decideEntryProposals(again.ids, again.ids, {});
    // The status was already set: it is kept.
    expect(await fieldsOf(wonderwall)).toEqual({ statut: 'en_cours', capo: 2 });
    expect(await repo.listEntryProposals(wonderwall)).toEqual([]);
    expect((await repo.listProposalsById(again.ids)).map((item) => item.status)).toEqual([
      'applied',
      'applied',
      'applied',
    ]);
    expect(await repo.listEntryLinks(wonderwall)).toMatchObject([
      { kind: 'related_to', outgoing: true, entry_id: hotel, title: 'Hotel California' },
    ]);
    expect(await repo.listEntryLinks(hotel)).toMatchObject([
      { kind: 'related_to', outgoing: false, entry_id: wonderwall, excerpt: 'jouer avec capo 2' },
    ]);
    expect(await codeOf(repo.decideEntryProposals(again.ids, [], {}))).toBe('proposal_decided');

    await repo.undoEntryProposals(again.ids);
    expect(await fieldsOf(wonderwall)).toEqual({ statut: 'en_cours' });
    expect(await repo.listEntryLinks(wonderwall)).toEqual([]);
    expect((await repo.listEntryProposals(wonderwall)).map((item) => item.id)).toEqual(again.ids);

    // Refused this time; a link made by hand can be removed.
    await repo.decideEntryProposals(again.ids, [], {});
    expect(await repo.listEntryProposals(wonderwall)).toEqual([]);
    expect(await fieldsOf(wonderwall)).toEqual({ statut: 'en_cours' });
  });

  it('applies Étoffer at once when the settings allow, and links can be removed', async () => {
    const { wonderwall, hotel } = await songs();
    const policy = (await repo.getAiSettings()).validation;
    await repo.saveAiSettings({ validation: { ...policy, update_entry: 'auto', link: 'auto' } });
    const stored = await storeEntryProposals({
      entryId: wonderwall,
      kind: 'enrich',
      proposals: enrichProposals(wonderwall, hotel),
    });
    expect(stored).toMatchObject({ applied: 3, pending: 0 });
    expect(await fieldsOf(wonderwall)).toEqual({ statut: 'en_cours', capo: 2 });

    const [link] = await repo.listEntryLinks(wonderwall);
    await repo.removeLink(defined(link).relation_id);
    expect(await repo.listEntryLinks(hotel)).toEqual([]);
    expect(await codeOf(repo.removeLink(defined(link).relation_id))).toBe('not_found');

    expect(
      await codeOf(
        storeEntryProposals({
          entryId: wonderwall,
          kind: 'rewrite',
          proposals: enrichProposals(wonderwall, hotel),
        }),
      ),
    ).not.toBe('none');
  });

  it('rewrites the content, keeps the first original, and refuses once the text changed', async () => {
    const { song, wonderwall } = await songs();
    const rewrite = (before: string): ProposalInput => ({
      id: crypto.randomUUID(),
      op: 'rewrite_entry',
      target_entry_id: wonderwall,
      payload: {
        content: textToDoc('Jouer avec un capodastre en case 2.'),
        content_text: 'Jouer avec un capodastre en case 2.',
        before_text: before,
      },
      preview: { title: 'Wonderwall', type_name: 'Morceau', fields: [], before: {}, note: null },
      reason: '',
      quote: null,
    });

    const first = await storeEntryProposals({
      entryId: wonderwall,
      kind: 'rewrite',
      proposals: [rewrite('jouer avec capo 2')],
    });
    expect(first).toMatchObject({ applied: 0, pending: 1 });
    await repo.decideEntryProposals(first.ids, first.ids, {});
    expect(await repo.getEntry(wonderwall)).toMatchObject({
      content_text: 'Jouer avec un capodastre en case 2.',
      raw_text: 'jouer avec capo 2',
      fields: { statut: 'en_cours' },
    });
    await repo.undoEntryProposals(first.ids);
    expect(await repo.getEntry(wonderwall)).toMatchObject({
      content_text: 'jouer avec capo 2',
      raw_text: null,
    });

    // The text changed after the AI read it: the rewrite would lose the new words.
    await repo.updateEntry(wonderwall, {
      content: textToDoc('jouer avec capo 2, puis 3'),
      content_text: 'jouer avec capo 2, puis 3',
    });
    expect(await codeOf(repo.decideEntryProposals(first.ids, first.ids, {}))).toBe('entry_changed');
    expect((await repo.listEntryProposals(wonderwall)).map((item) => item.id)).toEqual(first.ids);

    // Automatic for this type: done at once.
    const policy = (await repo.getAiSettings()).validation;
    await repo.saveAiSettings({ validation: { ...policy, rewrite_entry: { [song.id]: 'auto' } } });
    const second = await storeEntryProposals({
      entryId: wonderwall,
      kind: 'rewrite',
      proposals: [rewrite('jouer avec capo 2, puis 3')],
    });
    expect(second).toMatchObject({ applied: 1, pending: 0 });
    expect(await repo.getEntry(wonderwall)).toMatchObject({
      content_text: 'Jouer avec un capodastre en case 2.',
      raw_text: 'jouer avec capo 2, puis 3',
    });
  });

  // Links by hand and @ mentions (step 1, lot 2) ------------------------------------------------

  /** A space of notions, changed in this order: the last one is the most recent. */
  async function notions(...titles: string[]) {
    const ue5 = await space('UE5');
    const notion = await type('Notion');
    const ids: string[] = [];
    for (const title of titles) {
      ids.push(await repo.createEntry({ typeId: notion.id, spaceIds: [ue5.id], title }));
    }
    return { ue5, notion, ids };
  }

  const mention = (id: string, label: string) => ({ type: 'mention', attrs: { id, label } });
  const withMentions = (...nodes: object[]) => ({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Voir ' }, ...nodes] }],
  });

  it('finds entries by title: those starting with the words first, accents aside', async () => {
    const { ue5, ids } = await notions(
      'Blueprints',
      'Les Blueprints de classe',
      'Événements',
      'Variables',
    );
    const [blueprints, , , variables] = ids;
    // Changed last: most recent first when nothing else decides.
    await repo.updateEntry(defined(blueprints), { title: 'Blueprints' });
    await repo.fileCaptureAsSession((await repo.createCapture('Blueprints revus')).id, {
      spaceId: ue5.id,
      date: '2026-12-14',
    });

    const titles = async (query: string, options?: { exclude?: string; limit?: number }) =>
      (await repo.findEntries(query, options)).map((entry) => entry.title);
    expect(await titles('blueprint')).toEqual(['Blueprints', 'Les Blueprints de classe']);
    expect(await titles('  BLUEprints  de ')).toEqual(['Les Blueprints de classe']);
    expect(await titles('evene')).toEqual(['Événements']);
    // Nothing typed: the latest changed; sessions are not offered.
    expect(await titles('')).toEqual([
      'Blueprints',
      'Variables',
      'Événements',
      'Les Blueprints de classe',
    ]);
    expect(await titles('', { limit: 2, exclude: blueprints })).toEqual([
      'Variables',
      'Événements',
    ]);
    await repo.trashEntry(defined(variables));
    expect(await titles('variables')).toEqual([]);
  });

  it('links entries by hand, once, both ways for "related to", and never in a loop', async () => {
    const {
      ids: [game, mode, level, skill],
    } = await notions('Jeu', 'Mode histoire', 'Niveau 1', 'Saut');
    const [a, b, c, d] = [defined(game), defined(mode), defined(level), defined(skill)];

    const partOf = await repo.linkEntries(c, b, 'part_of');
    expect(await repo.linkEntries(c, b, 'part_of')).toBe(partOf);
    await repo.linkEntries(b, a, 'part_of');
    // a contains b, which contains c: c cannot contain a.
    expect(await codeOf(repo.linkEntries(a, c, 'part_of'))).toBe('link_loop');
    expect(await codeOf(repo.linkEntries(a, b, 'part_of'))).toBe('link_loop');
    expect(await codeOf(repo.linkEntries(d, d, 'related_to'))).toBe('link_loop');
    // Another kind of link is another hierarchy.
    await repo.linkEntries(a, c, 'prerequisite_of');

    const related = await repo.linkEntries(d, c, 'related_to');
    expect(await repo.linkEntries(c, d, 'related_to')).toBe(related);
    expect(await codeOf(repo.linkEntries(d, MISSING, 'related_to'))).toBe('not_found');

    expect(await repo.listEntryLinks(c)).toMatchObject([
      { kind: 'part_of', outgoing: true, entry_id: b, title: 'Mode histoire' },
      { kind: 'prerequisite_of', outgoing: false, entry_id: a },
      { kind: 'related_to', outgoing: false, entry_id: d },
    ]);
    await repo.trashEntry(a);
    expect(await codeOf(repo.linkEntries(d, a, 'related_to'))).toBe('not_found');
  });

  it('links an entry to those its content mentions, and follows the text', async () => {
    const {
      ids: [blueprints, events, variables],
    } = await notions('Blueprints', 'Événements', 'Variables');
    const [a, b, c] = [defined(blueprints), defined(events), defined(variables)];
    const mentions = async (id: string) =>
      (await repo.listEntryLinks(id))
        .filter((link) => link.kind === 'mentions' && link.outgoing)
        .map((link) => link.entry_id)
        .sort();

    await repo.updateEntry(a, {
      content: withMentions(mention(b, 'Événements'), mention(c, 'Variables'), mention(a, 'Moi')),
    });
    expect(await mentions(a)).toEqual([b, c].sort());
    expect(await repo.listEntryLinks(b)).toMatchObject([
      { kind: 'mentions', outgoing: false, entry_id: a },
    ]);

    // A mention removed from the text loses its link; a link made by hand stays.
    await repo.linkEntries(a, b, 'related_to');
    await repo.updateEntry(a, { content: withMentions(mention(c, 'Variables')) });
    expect(await mentions(a)).toEqual([c]);
    expect((await repo.listEntryLinks(a)).map((link) => link.kind).sort()).toEqual([
      'mentions',
      'related_to',
    ]);

    // Titles as they are now, the trash included.
    await repo.updateEntry(c, { title: 'Variables locales' });
    await repo.trashEntry(b);
    const titles = await repo.getEntryTitles([b, c, MISSING]);
    expect(titles).toHaveLength(2);
    expect(titles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: c, title: 'Variables locales', deleted: false }),
        expect.objectContaining({ id: b, title: 'Événements', deleted: true }),
      ]),
    );
  });

  it('searches titles, text fields, contents and sessions, words being typed included', async () => {
    const ue5 = await space('UE5');
    const guitar = await space('Guitare');
    const song = await type('Morceau', [{ key: 'tuning', label: 'Accordage', kind: 'text' }]);
    const notion = await type('Notion');
    const text = 'Intro en mi mineur avec capo 2. Les événements du refrain sont plus forts.';
    const wonderwall = await repo.createEntry({
      typeId: song.id,
      spaceIds: [guitar.id],
      title: 'Wonderwall',
    });
    await repo.updateEntry(wonderwall, { content: textToDoc(text), content_text: text });
    const hotel = await repo.createEntry({
      typeId: song.id,
      spaceIds: [guitar.id],
      title: 'Hotel California',
    });
    await repo.updateEntry(hotel, {
      fields: { tuning: 'standard' },
      content: textToDoc('Capo 7, arpèges.'),
      content_text: 'Capo 7, arpèges.',
    });
    const events = await repo.createEntry({
      typeId: notion.id,
      spaceIds: [ue5.id],
      title: 'Événements',
    });
    await repo.fileCaptureAsSession(
      (await repo.createCapture('Travaillé le capo sur Wonderwall, 30 min.')).id,
      { spaceId: guitar.id, date: '2026-12-14' },
    );

    const ids = async (query: string, options?: { spaceId?: string; typeId?: string }) =>
      (await repo.searchAll(query, options)).map((result) => result.entry_id);
    const [first, session] = await repo.searchAll('wonderw');
    expect(first?.entry_id).toBe(wonderwall);
    expect(session?.title).toBe('');
    expect(session?.fields).toMatchObject({ date: '2026-12-14' });
    expect(await ids('cali')).toEqual([hotel]);
    expect(await ids('evenement')).toEqual([events, wonderwall]);
    expect(await ids('capo refrain')).toEqual([wonderwall]);
    expect(await ids('standard')).toEqual([hotel]);
    expect(await ids('le de')).toEqual([]);
    expect(await ids('')).toEqual([]);
    expect((await ids('capo', { spaceId: guitar.id, typeId: song.id })).sort()).toEqual(
      [wonderwall, hotel].sort(),
    );

    const [found] = await repo.searchAll('refrain');
    expect(found?.excerpt).toContain(`${MARK_START}refrain${MARK_END}`);
    expect(found?.space_ids).toEqual([guitar.id]);
    const [hotelResult] = await repo.searchAll('hotel');
    // Found by its title only: the beginning of its text.
    expect(hotelResult?.excerpt).toBe('Capo 7, arpèges.');

    await repo.trashEntry(events);
    expect(await ids('evenement')).toEqual([wonderwall]);
  });

  it('keeps the states an entry had, and puts one back', async () => {
    const {
      ids: [blueprints, events],
    } = await notions('Blueprints', 'Événements');
    const [entry, other] = [defined(blueprints), defined(events)];
    const reasons = async () =>
      (await repo.listVersions(entry)).map(
        (version) => `${version.actor}:${version.reason}:${version.snapshot.content_text}`,
      );

    // Typed right after it was made: one editing session, nothing kept yet.
    await repo.updateEntry(entry, { content: textToDoc('des noeuds'), content_text: 'des noeuds' });
    expect(await repo.listVersions(entry)).toEqual([]);

    // The AI rewrites it: what it held before is kept.
    const proposals = await storeEntryProposals({
      entryId: entry,
      kind: 'rewrite',
      proposals: [
        {
          id: crypto.randomUUID(),
          op: 'rewrite_entry',
          target_entry_id: entry,
          payload: {
            content: textToDoc('Des nœuds reliés.'),
            content_text: 'Des nœuds reliés.',
            before_text: 'des noeuds',
          },
          preview: { title: 'Blueprints', type_name: 'Notion', fields: [], before: {}, note: null },
          reason: '',
          quote: null,
        },
      ],
    });
    await repo.decideEntryProposals(proposals.ids, proposals.ids, {});
    expect(await reasons()).toEqual(['ai_app:rewrite:des noeuds']);

    // Changed by hand right after: what the AI wrote is kept too, once.
    await repo.updateEntry(entry, { title: 'Blueprints UE5' });
    await repo.updateEntry(entry, { title: 'Blueprints (UE5)' });
    expect(await reasons()).toEqual(['user:edit:Des nœuds reliés.', 'ai_app:rewrite:des noeuds']);

    // Back to the state before the AI; the state it had joins the history.
    const before = (await repo.listVersions(entry))[1];
    await repo.restoreVersion(defined(before).id);
    expect(await repo.getEntry(entry)).toMatchObject({
      title: 'Blueprints',
      content_text: 'des noeuds',
      raw_text: null,
    });
    const [restored] = await repo.listVersions(entry);
    expect(restored).toMatchObject({
      actor: 'user',
      reason: 'restore',
      snapshot: { title: 'Blueprints (UE5)', content_text: 'Des nœuds reliés.' },
    });
    expect(await codeOf(repo.restoreVersion(MISSING))).toBe('not_found');

    // In the trash, an entry is not changed: it is taken out first.
    await repo.linkEntries(entry, other, 'related_to');
    await repo.trashEntry(entry);
    expect(await codeOf(repo.restoreVersion(defined(before).id))).toBe('not_found');
    expect(await repo.listTrash()).toMatchObject([{ id: entry, title: 'Blueprints' }]);
    await repo.restoreEntry(entry);
    expect(await repo.listTrash()).toEqual([]);
    expect(await repo.getEntry(entry)).toMatchObject({ deleted_at: null, title: 'Blueprints' });
    expect(await codeOf(repo.restoreEntry(entry))).toBe('not_found');

    // Deleted for good from the trash only, with its history and links.
    expect(await codeOf(repo.deleteEntryForever(entry))).toBe('not_found');
    await repo.trashEntry(entry);
    await repo.deleteEntryForever(entry);
    expect(await repo.getEntry(entry)).toBeNull();
    expect(await repo.listVersions(entry)).toEqual([]);
    expect(await repo.listEntryLinks(other)).toEqual([]);
    expect(await repo.listTrash()).toEqual([]);
  });

  it('applies changes made without a network, keeping what changed elsewhere (step 13)', async () => {
    const japanese = await space('Japonais');
    const lesson = await type('Leçon');
    const id = await repo.createEntry({
      typeId: lesson.id,
      spaceIds: [japanese.id],
      title: 'Particules',
    });
    await repo.updateEntry(id, {
      fields: { statut: 'À faire', note: 12, lien: 'https://example.test' },
      content: textToDoc('は'),
      content_text: 'は',
    });
    const read = async () => {
      const entry = defined((await repo.getEntry(id)) ?? undefined);
      return { title: entry.title, fields: entry.fields, content: entry.content };
    };
    const offlineReasons = async () =>
      (await repo.listVersions(id)).filter((version) => version.reason === 'offline');

    // Nothing changed elsewhere: applied as they are, a field taken out too.
    let base = await read();
    expect(
      await repo.applyKeptEdit(id, base, {
        title: 'Particules は et が',
        fields: { statut: 'En cours', note: 12 },
      }),
    ).toEqual({ conflict: false, fields: { statut: 'En cours', note: 12 } });
    expect(await read()).toMatchObject({ title: 'Particules は et が' });

    // A field changed elsewhere keeps its value; the one changed here takes its own.
    base = await read();
    await repo.updateEntry(id, { fields: { ...base.fields, note: 15 } });
    expect(await repo.applyKeptEdit(id, base, { fields: { statut: 'Fini', note: 12 } })).toEqual({
      conflict: false,
      fields: { statut: 'Fini', note: 15 },
    });
    expect(await offlineReasons()).toEqual([]);

    // The title changed elsewhere too: the version made here wins, the other stays in the history.
    base = await read();
    await repo.updateEntry(id, { title: 'Particules (bis)' });
    const answer = await repo.applyKeptEdit(id, base, {
      title: 'Particules : révision',
      content: textToDoc('は ici'),
      content_text: 'は ici',
    });
    expect(answer.conflict).toBe(true);
    expect(await repo.getEntry(id)).toMatchObject({
      title: 'Particules : révision',
      content_text: 'は ici',
    });
    expect(await offlineReasons()).toMatchObject([
      { actor: 'user', snapshot: { title: 'Particules (bis)', content_text: 'は' } },
    ]);

    // The same changes sent again (an answer lost on the way) change nothing, and are no conflict.
    expect(
      (
        await repo.applyKeptEdit(id, base, {
          title: 'Particules : révision',
          content: textToDoc('は ici'),
          content_text: 'は ici',
        })
      ).conflict,
    ).toBe(false);

    // In the trash too; an entry gone for good is not found.
    await repo.trashEntry(id);
    expect((await repo.applyKeptEdit(id, await read(), { fields: { etoiles: 4 } })).fields).toEqual(
      { etoiles: 4 },
    );
    expect(await codeOf(repo.applyKeptEdit(MISSING, base, { title: 'x' }))).toBe('not_found');
  });

  it('keeps the links the Librarian made when the session text changes', async () => {
    const filed = await fileA1();
    await repo.decideProposals(filed.captureId, [filed.toWonderwall], {});
    await repo.updateEntry(filed.sessionId, {
      content: textToDoc('Wonderwall en entier, enfin.'),
      content_text: 'Wonderwall en entier, enfin.',
    });
    expect(await repo.listEntryLinks(filed.sessionId)).toMatchObject([
      { kind: 'mentions', outgoing: true, entry_id: filed.wonderwall },
    ]);
  });
  // Views and links to an entry (step 1, lot 3) --------------------------------------------------

  it('lists the entries of a space with their fields, for its views', async () => {
    const guitar = await space('Guitare');
    const song = await type('Morceau', [STATUS, CAPO]);
    const id = await repo.createEntry({ typeId: song.id, spaceIds: [guitar.id], title: 'Creep' });
    await repo.updateEntry(id, { fields: { statut: 'en_cours', capo: 3 } });
    const [entry] = await repo.listSpaceEntries(guitar.id);
    expect(entry).toMatchObject({
      id,
      type_id: song.id,
      title: 'Creep',
      fields: { statut: 'en_cours', capo: 3 },
    });
    expect(Date.parse(defined(entry).created_at)).toBeLessThanOrEqual(
      Date.parse(defined(entry).updated_at),
    );
  });

  it('keeps the views of a space, in their order, with their settings', async () => {
    const games = await space('Jeux');
    const other = await space('Guitare');
    const game = await type('Jeu', [STATUS]);
    expect(await repo.listViews(games.id)).toEqual([]);

    const all = await repo.createView({
      spaceId: games.id,
      typeId: null,
      name: ' Tout ',
      layout: 'table',
    });
    expect(all).toMatchObject({
      space_id: games.id,
      type_id: null,
      name: 'Tout',
      layout: 'table',
      config: { sort: null, filters: [], group_by: null, hidden: [], cover: null },
    });
    const config = {
      sort: { key: '$title', dir: 'asc' as const },
      filters: [{ key: 'statut', op: 'is' as const, value: ['en_cours'] }],
      group_by: 'statut',
      hidden: ['$created'],
      cover: null,
    };
    const covers = await repo.createView({
      spaceId: games.id,
      typeId: game.id,
      name: 'Couvertures',
      layout: 'gallery',
      config,
    });
    expect(covers.config).toEqual(config);
    await repo.createView({ spaceId: other.id, typeId: null, name: 'Morceaux', layout: 'table' });
    expect((await repo.listViews(games.id)).map((view) => view.name)).toEqual([
      'Tout',
      'Couvertures',
    ]);

    const renamed = await repo.updateView(covers.id, {
      name: 'En cours',
      config: { ...config, group_by: null },
    });
    expect(renamed).toMatchObject({ name: 'En cours', type_id: game.id, layout: 'gallery' });
    expect(renamed.config.group_by).toBeNull();
    expect(await codeOf(repo.updateView(covers.id, { name: '  ' }))).toBe('invalid');
    expect(await codeOf(repo.updateView(MISSING, { name: 'Autre' }))).toBe('not_found');
    expect(
      await codeOf(repo.createView({ spaceId: MISSING, typeId: null, name: 'X', layout: 'table' })),
    ).toBe('invalid');

    await repo.deleteView(all.id);
    expect(await codeOf(repo.deleteView(all.id))).toBe('not_found');
    expect((await repo.listViews(games.id)).map((view) => view.name)).toEqual(['En cours']);

    // A view goes with its type, and with its space.
    await repo.deleteType(game.id);
    expect(await repo.listViews(games.id)).toEqual([]);
    await repo.deleteSpace(other.id);
    expect(await repo.listViews(other.id)).toEqual([]);
  });

  it('keeps where the entries sit in a tier list, in a backup too, and drops it with the view', async () => {
    const games = await space('Jeux');
    const game = await type('Jeu', [STATUS]);
    const add = (title: string) =>
      repo.createEntry({ typeId: game.id, spaceIds: [games.id], title });
    const zelda = await add('Zelda');
    const hades = await add('Hades');
    const list = await repo.createView({
      spaceId: games.id,
      typeId: game.id,
      name: 'Switch 2',
      layout: 'tierlist',
      config: {
        sort: null,
        filters: [],
        group_by: null,
        hidden: [],
        cover: null,
        tiers: [
          { id: 's', label: 'S', color: 'pink' },
          { id: 'a', label: 'A', color: 'orange' },
        ],
      },
    });
    expect(list.config.tiers?.map((tier) => tier.label)).toEqual(['S', 'A']);
    expect(await repo.listPlacements(list.id)).toEqual([]);

    const place = (view_id: string, entry_id: string, tier: string | null, rank: number) => ({
      view_id,
      entry_id,
      tier,
      rank,
    });
    await repo.applyKeptChanges({
      checks: [],
      places: [place(list.id, zelda, 's', 1), place(list.id, hades, 's', 0.5)],
    });
    expect(await repo.listPlacements(list.id)).toEqual([
      { view_id: list.id, entry_id: hades, tier: 's', rank: 0.5 },
      { view_id: list.id, entry_id: zelda, tier: 's', rank: 1 },
    ]);
    // Placed again: it moves.
    await repo.applyKeptChanges({ checks: [], places: [place(list.id, hades, 'a', 0)] });
    expect((await repo.listPlacements(list.id)).map((p) => `${p.tier}:${p.rank}`)).toEqual([
      'a:0',
      's:1',
    ]);
    // Only a tier list places entries, and only known entries: the rest is passed over.
    const table = await repo.createView({
      spaceId: games.id,
      typeId: null,
      name: 'Tout',
      layout: 'table',
    });
    await repo.applyKeptChanges({
      checks: [],
      places: [
        place(table.id, zelda, 's', 0),
        place(list.id, MISSING, 's', 0),
        place(MISSING, zelda, 's', 0),
      ],
    });
    expect(await repo.listPlacements(table.id)).toEqual([]);
    expect(await repo.listPlacements(list.id)).toHaveLength(2);

    const backup = await repo.exportTables();
    expect(backup.tierlist_placements).toHaveLength(2);

    await repo.applyKeptChanges({ checks: [], places: [place(list.id, zelda, null, 0)] });
    expect((await repo.listPlacements(list.id)).map((p) => p.entry_id)).toEqual([hades]);
    await repo.deleteView(list.id);
    expect(await repo.listPlacements(list.id)).toEqual([]);

    const added = await repo.importBackup('add', backup);
    expect(added).toMatchObject({ views: 1, tierlist_placements: 2 });
    expect((await repo.listPlacements(list.id)).map((p) => p.entry_id)).toEqual([hades, zelda]);
  });

  it('keeps a dashboard for the account and one per space, in a backup too', async () => {
    const guitar = await space('Guitare');
    expect(await repo.getDashboard(null)).toBeNull();
    expect(await repo.getDashboard(guitar.id)).toBeNull();

    const time = newWidget('number', 'time', { measure: '$duration', space_id: guitar.id });
    await repo.saveDashboard(null, [time, newWidget('goals', 'goals')]);
    await repo.saveDashboard(guitar.id, [newWidget('skills', 'skills')]);
    // Saved again: the same dashboard changes, no second one.
    await repo.saveDashboard(null, [time]);
    expect(await repo.getDashboard(null)).toEqual([time]);
    expect((await repo.getDashboard(guitar.id))?.map((widget) => widget.kind)).toEqual(['skills']);
    expect(await codeOf(repo.saveDashboard(MISSING, [time]))).toBe('not_found');

    const backup = await repo.exportTables();
    expect(backup.dashboards).toHaveLength(2);
    await repo.saveDashboard(null, []);
    expect(await repo.importBackup('add', backup)).toMatchObject({ dashboards: 0 });
    expect(await repo.getDashboard(null)).toEqual([]);
    await repo.importBackup('replace', backup);
    expect(await repo.getDashboard(null)).toEqual([time]);

    // A space's dashboard goes with it.
    const empty = await space('Vide');
    await repo.saveDashboard(empty.id, [time]);
    await repo.deleteSpace(empty.id);
    expect(await repo.getDashboard(empty.id)).toBeNull();

    // The guided creation keeps the widgets it was given.
    const created = await repo.createSpaceWithTypes({
      space: {
        name: 'Course',
        color: null,
        description: null,
        dashboard: [newWidget('monthly', 'months', { measure: '$duration' })],
      },
      types: [],
      typeIds: [],
      views: [],
    });
    expect((await repo.getDashboard(created.id))?.map((widget) => widget.id)).toEqual(['months']);
  });

  it('keeps the custom AI actions, changes and hides those of the app, in a backup too', async () => {
    const japanese = await space('Japonais');
    const lesson = await type('Leçon');
    expect(await repo.listActions()).toEqual([]);

    const memo = await repo.saveAction({
      id: null,
      builtin: null,
      draft: {
        name: 'Fiche mémo',
        instruction: 'Fais une fiche mémo.',
        type_id: lesson.id,
        space_id: null,
        knowledge: 'base',
        output: 'answer',
        target: 'entry',
        period_days: null,
        result_type_id: null,
      },
    });
    expect(memo).toMatchObject({ name: 'Fiche mémo', type_id: lesson.id, builtin: null });
    const changed = await repo.saveAction({
      id: memo.id,
      builtin: null,
      draft: { ...draftOf(memo), name: 'Mémo', space_id: null },
    });
    expect(changed).toMatchObject({ id: memo.id, name: 'Mémo' });
    // An action of the app, changed: stored once under its key, however often.
    const summary = {
      name: 'Résumé court',
      instruction: 'Résume en 3 points.',
      type_id: null,
      space_id: japanese.id,
      knowledge: 'base_general' as const,
      output: 'answer' as const,
      target: 'entry' as const,
      period_days: null,
      result_type_id: null,
    };
    await repo.saveAction({ id: null, builtin: 'summarize', draft: summary });
    await repo.saveAction({ id: null, builtin: 'summarize', draft: summary });
    expect((await repo.listActions()).map((action) => action.name).sort()).toEqual([
      'Mémo',
      'Résumé court',
    ]);
    expect(
      await codeOf(
        repo.saveAction({ id: null, builtin: null, draft: { ...summary, space_id: MISSING } }),
      ),
    ).toBe('not_found');
    expect(
      await codeOf(repo.saveAction({ id: null, builtin: null, draft: { ...summary, name: '  ' } })),
    ).toBe('invalid');

    // Removing the app's one hides it; removing one's own deletes it.
    const stored = await repo.listActions();
    const given = stored.find((action) => action.builtin === 'summarize');
    if (!given) throw new Error('no summary');
    await repo.removeAction(given);
    const hidden = (await repo.listActions()).find((action) => action.builtin === 'summarize');
    expect(hidden?.hidden).toBe(true);

    const backup = await repo.exportTables();
    expect(backup.ai_actions).toHaveLength(2);
    const mine = (await repo.listActions()).find((action) => action.builtin === null);
    if (!mine) throw new Error('no own action');
    await repo.removeAction(mine);
    expect(await repo.listActions()).toHaveLength(1);
    expect(await repo.importBackup('add', backup)).toMatchObject({ ai_actions: 1 });
    expect(await repo.listActions()).toHaveLength(2);

    // An action that creates an entry keeps the type of it; the type gone, it is the entry's own.
    const word = await type('Mot');
    const examples = await repo.saveAction({
      id: null,
      builtin: null,
      draft: { ...summary, space_id: null, output: 'new_entry', result_type_id: word.id },
    });
    expect(examples).toMatchObject({ output: 'new_entry', result_type_id: word.id });
    await repo.deleteType(word.id);
    expect((await repo.listActions()).find((one) => one.id === examples.id)?.result_type_id).toBe(
      null,
    );
    await repo.removeAction(examples);

    // An action goes with its type.
    await repo.deleteType(lesson.id);
    expect((await repo.listActions()).map((action) => action.builtin)).toEqual(['summarize']);
  });

  it('creates a space with the actions kept from its proposal, or nothing (step 7 lot 3)', async () => {
    const lessonId = crypto.randomUUID();
    const base = {
      instruction: 'Fais-le.',
      knowledge: 'base' as const,
      output: 'answer' as const,
      period_days: null,
    };
    const created = await repo.createSpaceWithTypes({
      space: {
        name: 'Japonais',
        color: null,
        description: null,
        actions: [
          { ...base, name: 'Fiche mémo', target: 'entry', type_id: lessonId, output: 'new_entry' },
          { ...base, name: 'Bilan de la semaine', target: 'space', type_id: null, period_days: 7 },
          { ...base, name: 'Exemples', target: 'entry', type_id: null },
        ],
      },
      types: [{ id: lessonId, name: 'Leçon', icon: null, fields: [] }],
      typeIds: [],
      views: [],
    });
    const actions = await repo.listActions();
    const named = (name: string) => actions.find((action) => action.name === name);
    expect(named('Fiche mémo')).toMatchObject({
      target: 'entry',
      type_id: lessonId,
      space_id: null,
      output: 'new_entry',
    });
    expect(named('Bilan de la semaine')).toMatchObject({
      target: 'space',
      space_id: created.id,
      period_days: 7,
    });
    expect(named('Exemples')).toMatchObject({
      target: 'entry',
      type_id: null,
      space_id: created.id,
    });

    // An action on a type outside the space: nothing is created.
    const spaces = (await repo.listSpaces()).length;
    expect(
      await codeOf(
        repo.createSpaceWithTypes({
          space: {
            name: 'Guitare',
            color: null,
            description: null,
            actions: [{ ...base, name: 'Ailleurs', target: 'entry', type_id: lessonId }],
          },
          types: [],
          typeIds: [],
          views: [],
        }),
      ),
    ).toBe('invalid');
    expect(await repo.listSpaces()).toHaveLength(spaces);
  });

  it('creates a space with the automations kept from its proposal, or nothing (step 7 lot 4)', async () => {
    const songId = crypto.randomUUID();
    const rule = {
      type_id: songId,
      trigger: 'worked_on' as const,
      when_field: null,
      when_value: null,
      field: 'statut',
      value: 'en_cours',
      only_from: [null, 'a_apprendre'],
    };
    await repo.createSpaceWithTypes({
      space: { name: 'Guitare', color: null, description: null, automations: [rule] },
      types: [{ id: songId, name: 'Morceau', icon: null, fields: [STATUS] }],
      typeIds: [],
      views: [],
    });
    expect(await repo.listAutomations()).toMatchObject([{ ...rule, builtin: null }]);

    // A rule on a type outside the space: nothing is created.
    const spaces = (await repo.listSpaces()).length;
    expect(
      await codeOf(
        repo.createSpaceWithTypes({
          space: { name: 'Jeux', color: null, description: null, automations: [rule] },
          types: [],
          typeIds: [],
          views: [],
        }),
      ),
    ).toBe('invalid');
    expect(await repo.listSpaces()).toHaveLength(spaces);
  });

  /** The level the user chose for a skill (spec 8.7), and their day (YYYY-MM-DD). */
  async function chooseLevel(skillId: string, level: number, day: string) {
    await repo.updateEntry(skillId, {
      fields: { ...(await fieldsOf(skillId)), level, level_set_at: day },
    });
  }

  /** What a day held, as the calendar puts it together. */
  async function dayOf(day: string) {
    return readDays(await repo.readDays(day, day), await repo.listTypes()).get(day);
  }
  /** The user's day an entry was made: the in-memory repo has a clock of its own. */
  async function dayMade(id: string) {
    return localDay(new Date(defined((await repo.getEntry(id)) ?? undefined).created_at));
  }

  it('gives a day what its session told, even validated later (step 14)', async () => {
    const told = '2026-11-20';
    const a1 = await fileA1(told);
    const { guitar, song, wonderwall, captureId, sessionId } = a1;
    const today = await dayMade(wonderwall);

    // Waiting for an answer: the day of the session only has the session. What was changed by hand
    // belongs to the day it was.
    const session = {
      id: sessionId,
      duration_min: 45,
      space_ids: [guitar.id],
      text: 'Wonderwall en entier.',
      picture_id: null,
    };
    expect(await dayOf(told)).toMatchObject({
      sessions: [session],
      minutes: 45,
      progress: [],
      added: [],
    });
    expect((await repo.readDays(told, told, { texts: false })).sessions).toMatchObject([
      { ...session, text: '' },
    ]);
    const entry = {
      id: wonderwall,
      title: 'Wonderwall',
      type_id: song.id,
      space_ids: [guitar.id],
    };
    const started = {
      sessions: [],
      progress: [{ entry, added: true, fields: [{ key: 'statut', to: 'En cours' }] }],
      advances: 1,
      added: [],
    };
    expect(await dayOf(today)).toMatchObject(started);

    const all = [a1.update, a1.creation, a1.toWonderwall, a1.toCreation];
    await repo.decideProposals(captureId, all, {});
    const learnt = {
      sessions: [{ id: sessionId }],
      // A first number (the capo) is no step forward, nor is the first status of an entry.
      progress: [{ entry, added: false, fields: [{ key: 'statut', to: 'Appris' }] }],
      advances: 1,
      added: [{ title: 'Hotel California', type_id: song.id }],
    };
    expect(await dayOf(told)).toMatchObject(learnt);
    expect(await dayOf(today)).toMatchObject(started);

    // Undone: nothing of it is left on the day. Decided again, then put back by hand: the same.
    await repo.undoDecisions(captureId);
    expect(await dayOf(told)).toMatchObject({ progress: [], added: [] });
    await repo.decideProposals(captureId, all, {});
    expect(await dayOf(told)).toMatchObject(learnt);
    const before = defined(
      (await repo.listVersions(wonderwall)).find((version) => version.reason === 'librarian'),
    );
    await repo.restoreVersion(before.id);
    expect((await fieldsOf(wonderwall))?.statut).toBe('en_cours');
    expect(await dayOf(told)).toMatchObject({
      progress: [],
      added: [{ title: 'Hotel California' }],
    });

    // Nothing of what is in the trash.
    await repo.trashEntry(wonderwall);
    expect(await dayOf(today)).toBeUndefined();
    await repo.restoreEntry(wonderwall);
    expect(await dayOf(today)).toMatchObject(started);
    await repo.trashEntry(sessionId);
    expect(await dayOf(told)).toBeUndefined();
  });

  it('gives a day what was learned: things to know, levels, goals reached (step 14)', async () => {
    const { skill, a, ka, trainingId } = await katakanaTraining();
    const today = await dayMade(skill);
    await repo.updateSkillItem(ka.id, { done: true });
    // The app's rule: the first thing to know checked starts the skill.
    const entry = { id: skill, title: 'Katakana' };
    expect(await dayOf(today)).toMatchObject({
      progress: [{ entry, added: false, level: { from: 0, to: 2 }, items: ['カ'], worked: null }],
      advances: 2,
      added: [],
    });

    const [japanese] = await repo.listSpaces();
    const spaceId = defined(japanese).id;
    const added = await repo.createGoals({ titles: ['Lire un menu'], year: 2027, spaceId });
    const goal = defined(added[0]);
    await repo.updateEntry(goal, { fields: { status: 'reached' } });
    await chooseLevel(skill, 4, today);
    expect(await dayOf(today)).toMatchObject({
      progress: [
        { entry: { id: goal, title: 'Lire un menu' }, reached: true },
        { entry, level: { from: 0, to: 4 }, items: ['カ'] },
      ],
      advances: 3,
    });

    // A step back is not shown: nothing to point at.
    await repo.updateEntry(goal, { fields: { status: 'open' } });
    await chooseLevel(skill, 0, today);
    await repo.updateSkillItem(ka.id, { done: false });
    expect(await dayOf(today)).toBeUndefined();

    // A training reviewed: its session proves the skill, on its day; so does the rule it set off.
    const day = '2026-11-21';
    const sessionId = await repo.finishTraining(trainingId, { date: day, durationMin: 4 });
    await repo.reviewTraining(trainingId, { skillIds: [skill], itemIds: [a.id] });
    const reviewed = {
      sessions: [{ id: sessionId, duration_min: 4 }],
      progress: [
        {
          entry,
          level: { from: 0, to: 2 },
          items: ['ア'],
          worked: ['Entraînement : 0 sur 3 juste.'],
        },
      ],
      advances: 2,
    };
    expect(await dayOf(day)).toMatchObject(reviewed);

    // A backup brings the days back as they were.
    await repo.importBackup('replace', await repo.exportTables());
    expect(await dayOf(day)).toMatchObject(reviewed);
  });

  it('keeps the mark and the words of a day, in a backup too (step 14)', async () => {
    const notes = async () => (await repo.readDays('2026-12-01', '2026-12-31')).notes;
    await repo.saveDayNote('2026-12-30', { rating: 4 });
    await repo.saveDayNote('2026-12-30', { note: 'Bonne journée.' });
    await repo.saveDayNote('2026-12-31', { note: 'Repos.' });
    const saved = [
      { day: '2026-12-30', rating: 4, note: 'Bonne journée.' },
      { day: '2026-12-31', rating: null, note: 'Repos.' },
    ];
    expect(await notes()).toEqual(saved);
    const backup = await repo.exportTables();
    expect(planExport(backup, '2026-12-31T10:00:00.000Z').texts).toContainEqual(
      expect.objectContaining({
        path: 'journal/Journées 2026.md',
        text: expect.stringContaining('Bonne journée.') as string,
      }),
    );

    // A mark taken back, words erased: the day is as if nothing had been said of it.
    await repo.saveDayNote('2026-12-30', { rating: null });
    await repo.saveDayNote('2026-12-31', { note: '' });
    expect(await notes()).toEqual([{ day: '2026-12-30', rating: null, note: 'Bonne journée.' }]);
    // Adding what is missing leaves the days there; replacing brings them back.
    await repo.importBackup('add', backup);
    expect(await notes()).toHaveLength(1);
    await repo.importBackup('replace', backup);
    expect(await notes()).toEqual(saved);

    expect(await codeOf(repo.saveDayNote('2026-12-31', { note: 'x'.repeat(1001) }))).toBe(
      'invalid',
    );
    expect(await codeOf(repo.saveDayNote('2026-12-31', { rating: 6 as 5 }))).toBe('invalid');
    expect(await codeOf(repo.readDays('2026-12-31', '2026-12-01'))).toBe('invalid');
    expect(await codeOf(repo.readDays('2025-01-01', '2026-12-31'))).toBe('invalid');
    expect(await notes()).toEqual(saved);
  });

  it('dates what was checked and chosen on a device from when it was, sent later (step 13)', async () => {
    const japanese = await space('Japonais');
    const kana = await repo.createSkill({ spaceId: japanese.id, title: 'Kana' });
    const a = await repo.addSkillItem(kana, 'あ');
    const i = await repo.addSkillItem(kana, 'い');
    const entry = { id: kana, title: 'Kana' };
    // Some days before the skill was made: the in-memory repo has a clock of its own.
    const made = Date.parse(defined((await repo.getEntry(kana)) ?? undefined).created_at);
    const ago = (days: number) => new Date(made - days * 86_400_000).toISOString();
    const dayAgo = (days: number) => localDay(new Date(ago(days)));
    const doneAt = async () =>
      (await repo.listSkillItems(kana)).map((item) => item.done_at && Date.parse(item.done_at));

    const checks = [
      { id: i.id, done: true, at: ago(2) },
      { id: a.id, done: true, at: ago(3) },
      // Deleted since then: passed over.
      { id: MISSING, done: true, at: ago(3) },
    ];
    await repo.applyKeptChanges({ checks, places: [] });
    expect(await doneAt()).toEqual([Date.parse(ago(3)), Date.parse(ago(2))]);
    // The app's rule started the skill with the first of them, on its day.
    expect(await dayOf(dayAgo(3))).toMatchObject({
      progress: [{ entry, level: { from: 0, to: 2 }, items: ['あ'] }],
    });
    expect(await dayOf(dayAgo(2))).toMatchObject({
      progress: [{ entry, level: null, items: ['い'] }],
    });

    // Sent again (an answer lost on the way): nothing changes. Nor does it when unchecked before
    // it was checked elsewhere.
    await repo.applyKeptChanges({ checks, places: [] });
    await repo.applyKeptChanges({ checks: [{ id: i.id, done: false, at: ago(5) }], places: [] });
    expect(await doneAt()).toEqual([Date.parse(ago(3)), Date.parse(ago(2))]);
    await repo.applyKeptChanges({ checks: [{ id: i.id, done: false, at: ago(1) }], places: [] });
    expect(await doneAt()).toEqual([Date.parse(ago(3)), null]);

    // A level chosen on a device that had not seen what the rule did: no conflict, on its day.
    const level = { level: 3, level_set_at: dayAgo(1) };
    expect(
      await repo.applyKeptEdit(
        kana,
        { title: 'Kana', fields: { level: 0 }, content: null },
        { fields: level },
        ago(1),
      ),
    ).toEqual({ conflict: false, fields: level });
    expect(await dayOf(dayAgo(1))).toMatchObject({
      progress: [{ entry, level: { from: 2, to: 3 }, items: [] }],
    });
    expect((await repo.listSkills())[0]).toMatchObject({ level: 3, items_done: 1, fields: level });

    // A clock that is wrong is not believed: now.
    await repo.applyKeptChanges({
      checks: [{ id: i.id, done: true, at: '2020-01-01T00:00:00.000Z' }],
      places: [],
    });
    expect((await doneAt())[1]).toBeGreaterThanOrEqual(made);
  });

  it('runs the automations of a type, whatever made the change (step 7 lot 4)', async () => {
    const japanese = await space('Japonais');
    // The app's rule: a thing to know checked takes the skill from « Pas commencé » to « En cours ».
    const kana = await repo.createSkill({ spaceId: japanese.id, title: 'Kana' });
    const a = await repo.addSkillItem(kana, 'あ');
    expect((await repo.getEntry(kana))?.fields.level).toBe(0);
    await repo.updateSkillItem(a.id, { done: true });
    expect((await repo.getEntry(kana))?.fields.level).toBe(2);
    expect((await repo.listVersions(kana)).map((version) => version.reason)).toContain(
      'automation',
    );
    // A level chosen stays.
    await chooseLevel(kana, 3, '2026-12-24');
    await repo.updateSkillItem((await repo.addSkillItem(kana, 'い')).id, { done: true });
    expect((await repo.getEntry(kana))?.fields.level).toBe(3);

    // The user's rules: a session that mentions a song works on it; its status set off another.
    const guitar = await space('Guitare');
    const song = await type('Morceau', [
      STATUS,
      { key: 'joue', label: 'Je le joue', kind: 'checkbox' },
    ]);
    expect(await repo.listAutomations()).toEqual([]);
    const started = await repo.saveAutomation({
      id: null,
      builtin: null,
      draft: {
        type_id: song.id,
        trigger: 'worked_on',
        when_field: null,
        when_value: null,
        field: 'statut',
        value: 'en_cours',
        only_from: [null, 'a_apprendre'],
      },
    });
    expect(started).toMatchObject({
      builtin: null,
      field: 'statut',
      only_from: [null, 'a_apprendre'],
    });
    await repo.saveAutomation({
      id: null,
      builtin: null,
      draft: {
        type_id: song.id,
        trigger: 'field_set',
        when_field: 'statut',
        when_value: 'appris',
        field: 'joue',
        value: true,
        only_from: null,
      },
    });
    const wonderwall = await repo.createEntry({
      typeId: song.id,
      spaceIds: [guitar.id],
      title: 'Wonderwall',
    });
    const session = await repo.fileCaptureAsSession((await repo.createCapture('Wonderwall')).id, {
      spaceId: guitar.id,
      date: '2026-12-24',
    });
    await repo.updateEntry(session, { content: withMentions(mention(wonderwall, 'Wonderwall')) });
    expect((await repo.getEntry(wonderwall))?.fields).toEqual({ statut: 'en_cours' });
    // The fields an update gives back are those the rules left.
    expect(await repo.updateEntry(wonderwall, { fields: { statut: 'appris' } })).toEqual({
      statut: 'appris',
      joue: true,
    });
    expect(
      await codeOf(
        repo.saveAutomation({
          id: null,
          builtin: null,
          draft: { ...started, trigger: 'field_set', when_field: null, when_value: null },
        }),
      ),
    ).toBe('invalid');
    expect(
      await codeOf(
        repo.saveAutomation({ id: null, builtin: null, draft: { ...started, type_id: MISSING } }),
      ),
    ).toBe('not_found');

    // The app's rule, changed, then removed: stored once under its key, then hidden.
    const skillType = defined((await repo.listTypes()).find((one) => one.system_kind === 'skill'));
    const given = {
      type_id: skillType.id,
      trigger: 'worked_on' as const,
      when_field: null,
      when_value: null,
      field: 'level',
      value: 1,
      only_from: [0],
    };
    await repo.saveAutomation({ id: null, builtin: 'skill_started', draft: given });
    const changed = await repo.saveAutomation({ id: null, builtin: 'skill_started', draft: given });
    expect(changed).toMatchObject({ builtin: 'skill_started', value: 1, hidden: false });
    const kanji = await repo.createSkill({ spaceId: japanese.id, title: 'Kanji' });
    await repo.updateSkillItem((await repo.addSkillItem(kanji, '日')).id, { done: true });
    expect((await repo.getEntry(kanji))?.fields.level).toBe(1);
    await repo.removeAutomation(changed);
    expect((await repo.listAutomations()).find((rule) => rule.builtin !== null)?.hidden).toBe(true);
    const kata = await repo.createSkill({ spaceId: japanese.id, title: 'Katakana' });
    await repo.updateSkillItem((await repo.addSkillItem(kata, 'ア')).id, { done: true });
    expect((await repo.getEntry(kata))?.fields.level).toBe(0);

    // In a backup; a rule goes with its type.
    const backup = await repo.exportTables();
    expect(backup.automations).toHaveLength(3);
    const own = (await repo.listAutomations()).filter((rule) => rule.builtin === null);
    await repo.removeAutomation(defined(own[0]));
    expect(await repo.importBackup('add', backup)).toMatchObject({ automations: 1 });
    await repo.trashEntry(wonderwall);
    await repo.deleteEntryForever(wonderwall);
    await repo.deleteType(song.id);
    expect((await repo.listAutomations()).map((rule) => rule.builtin)).toEqual(['skill_started']);
  });

  it('finds the entries of one type only, for a link field', async () => {
    const japanese = await space('Japonais');
    const chapter = await type('Chapitre');
    const lesson = await type('Leçon');
    await repo.createEntry({ typeId: chapter.id, spaceIds: [japanese.id], title: 'Les kana' });
    await repo.createEntry({
      typeId: lesson.id,
      spaceIds: [japanese.id],
      title: 'Les kana, leçon 1',
    });
    expect(
      (await repo.findEntries('les kana', { typeId: chapter.id })).map((e) => e.title),
    ).toEqual(['Les kana']);
    expect(await repo.findEntries('les kana')).toHaveLength(2);
  });

  it('links an entry to the one a field points to, and follows the field', async () => {
    const japanese = await space('Japonais');
    const chapter = await type('Chapitre');
    const lesson = await type('Leçon', [
      { key: 'chapitre', label: 'Chapitre', kind: 'entry_ref', ref_type_id: chapter.id },
    ]);
    const kana = await repo.createEntry({
      typeId: chapter.id,
      spaceIds: [japanese.id],
      title: 'Kana',
    });
    const kanji = await repo.createEntry({
      typeId: chapter.id,
      spaceIds: [japanese.id],
      title: 'Kanji',
    });
    const hiragana = await repo.createEntry({
      typeId: lesson.id,
      spaceIds: [japanese.id],
      title: 'Hiragana',
    });
    const pointed = async () =>
      (await repo.listEntryLinks(hiragana))
        .filter((link) => link.kind === 'mentions' && link.outgoing)
        .map((link) => link.entry_id);

    await repo.updateEntry(hiragana, { fields: { chapitre: kana } });
    expect(await pointed()).toEqual([kana]);
    expect(await repo.listEntryLinks(kana)).toMatchObject([
      { kind: 'mentions', outgoing: false, entry_id: hiragana },
    ]);
    await repo.updateEntry(hiragana, { fields: { chapitre: kanji } });
    expect(await pointed()).toEqual([kanji]);

    // The text still mentions it: emptying the field keeps the link.
    await repo.updateEntry(hiragana, { content: withMentions(mention(kanji, 'Kanji')) });
    await repo.updateEntry(hiragana, { fields: {} });
    expect(await pointed()).toEqual([kanji]);
    await repo.updateEntry(hiragana, { content: null });
    expect(await pointed()).toEqual([]);
  });
  it('keeps the files of an entry, their pages for the search, and deletes them for good', async () => {
    const ue5 = await space('UE5');
    const course = await type('Cours');
    const entry = await repo.createEntry({
      typeId: course.id,
      spaceIds: [ue5.id],
      title: 'Blueprints',
    });

    expect(await codeOf(repo.addFile(entry, new File(['x'], 'archive.zip')))).toBe('file_refused');
    const pdf = await repo.addFile(
      entry,
      new File(['%PDF-1.7 fake'], 'Cours 3.pdf', { type: 'application/pdf' }),
    );
    expect(pdf).toMatchObject({ name: 'Cours 3.pdf', kind: 'pdf', extract_status: 'pending' });
    const picture = await repo.addFile(
      entry,
      new File(['png'], 'Graphe.PNG', { type: 'image/png' }),
    );
    expect(picture).toMatchObject({ kind: 'image', extract_status: 'skipped' });
    expect((await repo.listEntryFiles(entry)).map((file) => file.name)).toEqual([
      'Cours 3.pdf',
      'Graphe.PNG',
    ]);
    expect(await (await repo.readFile(pdf)).text()).toBe('%PDF-1.7 fake');
    expect(await repo.fileUrl(pdf)).toMatch(/^https?:\/\//);

    await repo.saveFilePages(pdf.id, ['Introduction', 'Le nœud BeginPlay', 'Annexe']);
    expect((await repo.listEntryFiles(entry))[0]).toMatchObject({
      extract_status: 'done',
      page_count: 3,
    });
    expect(await repo.searchAll('beginplay')).toMatchObject([
      { entry_id: entry, title: 'Blueprints', file_id: pdf.id, file_name: 'Cours 3.pdf', page: 2 },
    ]);
    const byTitle = await repo.searchAll('blueprints');
    expect(byTitle.map((result) => result.file_id)).toEqual([null]);
    expect(Object.keys(await repo.entryPictures([entry]))).toEqual([entry]);

    await repo.markFileFailed(pdf.id);
    expect((await repo.listEntryFiles(entry))[0]?.extract_status).toBe('failed');

    await repo.deleteFile(pdf.id);
    expect((await repo.listEntryFiles(entry)).map((file) => file.name)).toEqual(['Graphe.PNG']);
    expect(await repo.searchAll('beginplay')).toEqual([]);
    expect(await codeOf(repo.readFile(pdf))).not.toBe('none');

    // With its entry, for good, the picture goes too.
    await repo.trashEntry(entry);
    expect(await repo.entryPictures([entry])).toEqual({ [entry]: expect.any(String) as string });
    await repo.deleteEntryForever(entry);
    expect(await codeOf(repo.readFile(picture))).not.toBe('none');
    expect(await repo.cleanUpFiles()).toBe(0);
  });

  it('keeps the transcript of a YouTube video, once per entry', async () => {
    const japanese = await space('Japonais');
    const lesson = await type('Leçon');
    const entry = await repo.createEntry({
      typeId: lesson.id,
      spaceIds: [japanese.id],
      title: 'Me at the zoo',
    });
    const video = {
      entryId: entry,
      name: 'Me at the zoo',
      kind: 'youtube' as const,
      durationS: 19,
    };
    const transcript = await repo.startTranscript({ ...video, sourceRef: 'jNQXAC9IVRw' });
    expect(transcript).toMatchObject({ source_kind: 'youtube', source_ref: 'jNQXAC9IVRw' });
    expect(await codeOf(repo.startTranscript({ ...video, sourceRef: 'jNQXAC9IVRw' }))).toBe(
      'invalid',
    );
    expect(await codeOf(repo.startTranscript(video))).toBe('invalid');
    expect(
      await codeOf(
        repo.startTranscript({ ...video, kind: 'mp4', name: 'x.mp4', sourceRef: 'jNQXAC9IVRw' }),
      ),
    ).toBe('invalid');
    expect(await repo.listTranscripts(entry)).toEqual([
      expect.objectContaining({ id: transcript.id, source_ref: 'jNQXAC9IVRw' }),
    ]);
  });

  it('keeps the transcripts of an entry chunk by chunk, finds their moments, and deletes them', async () => {
    const japanese = await space('Japonais');
    const course = await type('Cours');
    const entry = await repo.createEntry({
      typeId: course.id,
      spaceIds: [japanese.id],
      title: 'Cours enregistré',
    });

    const transcript = await repo.startTranscript({
      entryId: entry,
      name: ' cours-1.mp4 ',
      kind: 'mp4',
      durationS: 1250.5,
    });
    expect(transcript).toMatchObject({
      entry_id: entry,
      name: 'cours-1.mp4',
      source_kind: 'mp4',
      source_ref: null,
      duration_s: 1250.5,
      done_s: 0,
      status: 'pending',
      language: null,
    });
    expect(
      await codeOf(
        repo.startTranscript({ entryId: MISSING, name: 'x.mp4', kind: 'mp4', durationS: 1 }),
      ),
    ).toBe('not_found');

    const first = [
      { start_s: 0, end_s: 4.5, text: 'Bonjour et bienvenue.' },
      { start_s: 4.5, end_s: 9, text: 'Les hiragana, puis les katakana.' },
    ];
    await repo.saveTranscriptPart(transcript.id, {
      fromS: 0,
      segments: first,
      doneS: 600,
      last: false,
      language: 'fr',
    });
    // The same chunk sent again replaces the first sending.
    await repo.saveTranscriptPart(transcript.id, {
      fromS: 0,
      segments: [...first, { start_s: 12, end_s: 20, text: 'La ligne K : ka, ki, ku.' }],
      doneS: 600,
      last: false,
      language: 'en',
    });
    expect(await repo.listTranscripts(entry)).toEqual([
      expect.objectContaining({
        id: transcript.id,
        done_s: 600,
        status: 'pending',
        language: 'fr',
      }),
    ]);
    await repo.saveTranscriptPart(transcript.id, {
      fromS: 600,
      segments: [{ start_s: 640, end_s: 650, text: 'Les katakana servent aux mots étrangers.' }],
      doneS: 1250.5,
      last: true,
      language: 'fr',
    });
    expect(await repo.transcriptLines(transcript.id)).toEqual([
      ...first,
      { start_s: 12, end_s: 20, text: 'La ligne K : ka, ki, ku.' },
      { start_s: 640, end_s: 650, text: 'Les katakana servent aux mots étrangers.' },
    ]);
    expect((await repo.listTranscripts(entry))[0]).toMatchObject({
      status: 'done',
      done_s: 1250.5,
    });

    const found = await repo.searchAll('étrangers');
    expect(found).toEqual([
      expect.objectContaining({
        entry_id: entry,
        file_id: null,
        file_name: 'cours-1.mp4',
        file_kind: 'transcript',
        page: null,
        transcript_id: transcript.id,
        start_s: 640,
      }),
    ]);
    expect(found[0]?.excerpt).toContain(`${MARK_START}étrangers${MARK_END}`);

    // A thing to know can point to a moment of it.
    const kana = await repo.createSkill({ spaceId: japanese.id, title: 'Kana' });
    await repo.applySourcePath(japanese.id, entry, [
      {
        id: crypto.randomUUID(),
        existing_id: kana,
        title: 'Kana',
        part_of: null,
        after: [],
        items: [
          {
            label: 'La ligne K',
            existing_item_id: null,
            resources: [
              {
                entry_id: entry,
                file_id: null,
                page: null,
                transcript_id: transcript.id,
                start_s: 12,
                label: '',
              },
            ],
            general: false,
          },
        ],
      },
    ]);
    expect((await repo.listSkillItems(kana))[0]?.resources).toEqual([
      expect.objectContaining({
        entry_id: entry,
        file_id: null,
        transcript_id: transcript.id,
        transcript_name: 'cours-1.mp4',
        start_s: 12,
      }),
    ]);

    await repo.deleteTranscript(transcript.id);
    expect(await repo.listTranscripts(entry)).toEqual([]);
    expect(await repo.searchAll('étrangers')).toEqual([]);
    expect((await repo.listSkillItems(kana))[0]?.resources).toEqual([]);
    expect(await codeOf(repo.deleteTranscript(transcript.id))).toBe('not_found');
  });

  it('knows whether the times of a transcript can be trusted, from every chunk of it', async () => {
    const japanese = await space('Japonais');
    const lesson = await type('Leçon');
    const entry = await repo.createEntry({
      typeId: lesson.id,
      spaceIds: [japanese.id],
      title: 'Salutations',
    });
    const { id } = await repo.startTranscript({
      entryId: entry,
      name: 'Salutations',
      kind: 'youtube',
      sourceRef: 'jNQXAC9IVRw',
      durationS: 1200,
    });
    const exactTimes = async () => (await repo.listTranscripts(entry))[0]?.exact_times;
    const chunk = (fromS: number, exact?: boolean) =>
      repo.saveTranscriptPart(id, {
        fromS,
        segments: [{ start_s: fromS, end_s: fromS + 5, text: `Dit à ${fromS}.` }],
        doneS: fromS + 600,
        last: fromS === 600,
        language: 'fr',
        exactTimes: exact,
      });
    expect(await exactTimes()).toBeNull();
    await chunk(0, true);
    expect(await exactTimes()).toBe(true);
    await chunk(600, false);
    expect(await exactTimes()).toBe(false);
    // Its first chunk again: what the others said of it does not count any more.
    await chunk(0, true);
    await chunk(600, true);
    expect(await exactTimes()).toBe(true);
    await chunk(0);
    expect(await exactTimes()).toBeNull();
  });

  it('replaces a transcript at once, and what led to its moments follows', async () => {
    const japanese = await space('Japonais');
    const lesson = await type('Leçon');
    const entry = await repo.createEntry({
      typeId: lesson.id,
      spaceIds: [japanese.id],
      title: 'Salutations',
    });
    const { id } = await repo.startTranscript({
      entryId: entry,
      name: 'Salutations',
      kind: 'youtube',
      sourceRef: 'jNQXAC9IVRw',
      durationS: 600,
    });
    await repo.saveTranscriptPart(id, {
      fromS: 0,
      segments: [
        { start_s: 0, end_s: 5, text: 'Bonjour.' },
        { start_s: 60, end_s: 70, text: 'Le matin, ohayo.' },
        { start_s: 75, end_s: 80, text: 'Plus poli, ohayo gozaimasu.' },
        { start_s: 200, end_s: 210, text: 'Le soir, konbanwa.' },
      ],
      doneS: 600,
      last: true,
      language: 'fr',
      exactTimes: false,
    });

    const skill = await repo.createSkill({ spaceId: japanese.id, title: 'Saluer' });
    const moment = (startS: number | null) => ({
      entry_id: entry,
      file_id: null,
      page: null,
      transcript_id: startS === null ? null : id,
      start_s: startS,
      label: '',
    });
    await repo.applySourcePath(japanese.id, entry, [
      {
        id: crypto.randomUUID(),
        existing_id: skill,
        title: 'Saluer',
        part_of: null,
        after: [],
        items: [
          {
            label: 'Le matin',
            existing_item_id: null,
            resources: [moment(60), moment(75), moment(200)],
            general: false,
          },
          {
            label: 'La leçon',
            existing_item_id: null,
            resources: [moment(null)],
            general: false,
          },
        ],
      },
    ]);
    const quiz = (citations: TrainingCitation[]) =>
      repo.startTraining({
        spaceId: japanese.id,
        title: 'QCM : Salutations',
        format: 'mcq',
        generator: 'ai',
        knowledge: 'base',
        targetIds: [entry],
        items: [
          {
            kind: 'mcq',
            prompt: { text: 'Le soir ?', choices: ['konbanwa', 'ohayo'] },
            expected: { choice: 0 },
            targets: [],
            citations,
          },
        ],
      });
    const going = await quiz([
      { entry_id: entry, label: 'Salutations, 3:22', transcript_id: id, start_s: 202 },
      { entry_id: entry, label: 'Salutations' },
    ]);
    // Finished, and its moment stays where it is: nothing stands in the way.
    const done = await quiz([
      { entry_id: entry, label: 'Salutations, 0:00', transcript_id: id, start_s: 0 },
    ]);
    const answered = defined((await trainingOf(done)).items[0]);
    await repo.answerTrainingItem(answered.id, { text: 'konbanwa', choice: 0 }, 'correct');
    await repo.finishTraining(done, { date: '2026-12-22', durationMin: 1 });

    const segments = [
      { start_s: 0, end_s: 4, text: 'Bonjour.' },
      { start_s: 48.6, end_s: 62, text: 'Le matin, ohayo. Plus poli, ohayo gozaimasu.' },
      { start_s: 171.5, end_s: 180, text: 'Le soir, konbanwa.' },
    ];
    const again = {
      segments,
      language: 'fr',
      exactTimes: true,
      moves: [
        { from_s: 0, to_s: 0 },
        { from_s: 60, to_s: 48.6 },
        { from_s: 75, to_s: 48.6 },
        { from_s: 200, to_s: 171.5 },
      ],
    };
    await repo.replaceTranscript(id, again);

    expect(await repo.transcriptLines(id)).toEqual(segments);
    expect(await repo.listTranscripts(entry)).toEqual([
      expect.objectContaining({ id, status: 'done', done_s: 600, exact_times: true }),
    ]);
    const items = await repo.listSkillItems(skill);
    // Two moments that are now the same sentence make one.
    expect(items[0]?.resources.map(({ start_s }) => start_s)).toEqual([48, 171]);
    expect(items[1]?.resources).toEqual([
      expect.objectContaining({ entry_id: entry, transcript_id: null, start_s: null }),
    ]);
    expect((await trainingOf(going)).items[0]?.citations).toEqual([
      { entry_id: entry, label: 'Salutations, 2:51', transcript_id: id, start_s: 171.5 },
      { entry_id: entry, label: 'Salutations' },
    ]);
    expect((await trainingOf(done)).items[0]).toMatchObject({
      result: 'correct',
      citations: [{ entry_id: entry, label: 'Salutations, 0:00', transcript_id: id, start_s: 0 }],
    });
    expect(await codeOf(repo.replaceTranscript(MISSING, again))).toBe('not_found');
  });

  it('exports every row of the account, ready to be written as Markdown', async () => {
    const guitar = await space('Guitare');
    const song = await type('Morceau', [STATUS, CAPO]);
    const wonderwall = await repo.createEntry({
      typeId: song.id,
      spaceIds: [guitar.id],
      title: 'Wonderwall',
    });
    await repo.updateEntry(wonderwall, { fields: { statut: 'appris', capo: 2 } });
    const oasis = await repo.createEntry({
      typeId: song.id,
      spaceIds: [guitar.id],
      title: 'Oasis',
    });
    await repo.linkEntries(wonderwall, oasis, 'part_of');
    const tab = await repo.addFile(
      wonderwall,
      new File(['%PDF-1.7 tab'], 'Tab.pdf', { type: 'application/pdf' }),
    );
    await repo.saveFilePages(tab.id, ['Intro', 'Refrain']);
    await repo.createCapture('Joué Wonderwall');

    const tables = await repo.exportTables();
    expect(tables.spaces.map((row) => row.name)).toEqual(['Guitare']);
    expect(tables.entries.map((row) => row.title).sort()).toEqual(['Oasis', 'Wonderwall']);
    expect(tables.entries.every((row) => !('search' in row))).toBe(true);
    expect(tables.entry_spaces).toHaveLength(2);
    expect(tables.relations).toMatchObject([
      { from_id: wonderwall, to_id: oasis, kind: 'part_of' },
    ]);
    expect(tables.files).toMatchObject([{ id: tab.id, name: 'Tab.pdf', bucket: 'files' }]);
    expect(tables.file_pages.map((row) => row.text)).toEqual(['Intro', 'Refrain']);
    expect(tables.captures.map((row) => row.raw_text)).toEqual(['Joué Wonderwall']);

    const plan = planExport(tables, '2026-12-14T10:00:00.000Z');
    expect(plan.files.map((file) => file.path)).toEqual(['fiches/Guitare/Wonderwall/Tab.pdf']);
    const [file] = plan.files;
    expect(await (await repo.readFile({ path: defined(file).storagePath })).text()).toBe(
      '%PDF-1.7 tab',
    );
    const markdown = plan.texts.find((item) => item.path === 'fiches/Guitare/Wonderwall.md');
    expect(markdown?.text).toContain('Statut: "Appris"\nCapo: 2\n');
    expect(markdown?.text).toContain('- Fait partie de : [Oasis](Oasis.md)');
  });

  it('imports a backup: what is missing comes back, or everything as it was', async () => {
    const guitar = await space('Guitare');
    const song = await type('Morceau', [STATUS, CAPO]);
    const wonderwall = await repo.createEntry({
      typeId: song.id,
      spaceIds: [guitar.id],
      title: 'Wonderwall',
    });
    await repo.updateEntry(wonderwall, { fields: { statut: 'appris', capo: 2 } });
    const oasis = await repo.createEntry({
      typeId: song.id,
      spaceIds: [guitar.id],
      title: 'Oasis',
    });
    await repo.linkEntries(wonderwall, oasis, 'part_of');
    const tab = await repo.addFile(
      wonderwall,
      new File(['%PDF-1.7 tab'], 'Tab.pdf', { type: 'application/pdf' }),
    );
    await repo.saveFilePages(tab.id, ['Intro', 'Refrain']);
    const backup = await repo.exportTables();

    // Nothing is missing: nothing comes back, nothing changes.
    await repo.updateEntry(wonderwall, { title: 'Wonderwall (live)' });
    const nothing = await repo.importBackup('add', backup);
    expect(nothing.entries).toBe(0);
    expect((await repo.getEntry(wonderwall))?.title).toBe('Wonderwall (live)');

    // An entry deleted for good comes back, with its link; its file, without content yet.
    await repo.trashEntry(wonderwall);
    await repo.deleteEntryForever(wonderwall);
    const added = await repo.importBackup('add', backup);
    expect(added).toMatchObject({ entries: 1, relations: 1, files: 1, spaces: 0 });
    expect(await repo.getEntry(wonderwall)).toMatchObject({
      title: 'Wonderwall',
      fields: { statut: 'appris', capo: 2 },
      space_ids: [guitar.id],
    });
    expect(await repo.listEntryFiles(wonderwall)).toMatchObject([{ id: tab.id, name: 'Tab.pdf' }]);
    expect(await codeOf(repo.readFile(tab))).toBe('not_found');
    expect(await repo.restoreFile(tab.path, new Blob(['%PDF-1.7 tab']), 'application/pdf')).toBe(
      'stored',
    );
    expect(await repo.restoreFile(tab.path, new Blob(['autre']), 'application/pdf')).toBe('exists');
    expect(await (await repo.readFile(tab)).text()).toBe('%PDF-1.7 tab');

    // Replace: what was added since goes, what the backup had is back as it was.
    const later = await repo.createEntry({
      typeId: song.id,
      spaceIds: [guitar.id],
      title: 'Live Forever',
    });
    await repo.updateEntry(oasis, { title: 'Oasis (groupe)' });
    const replaced = await repo.importBackup('replace', backup);
    expect(replaced).toMatchObject({ entries: 2, spaces: 1, files: 1 });
    expect(await repo.getEntry(later)).toBeNull();
    expect((await repo.getEntry(oasis))?.title).toBe('Oasis');
    expect((await repo.listSpaces()).map((row) => row.name)).toEqual(['Guitare']);
    // The file came back with its row: its content is not cleaned up.
    expect(await repo.cleanUpFiles()).toBe(0);
    expect(await (await repo.readFile(tab)).text()).toBe('%PDF-1.7 tab');
  });

  it('keeps the skills: things to know in their order, checked, and the level chosen', async () => {
    const japanese = await space('Japonais');
    const hiragana = await repo.createSkill({ spaceId: japanese.id, title: ' Hiragana ' });
    const kanji = await repo.createSkill({ spaceId: japanese.id, title: 'Kanji' });
    expect(await repo.listSkills()).toMatchObject([
      { id: hiragana, title: 'Hiragana', level: 0, space_ids: [japanese.id], items_total: 0 },
      { id: kanji, title: 'Kanji', level: 0, items_done: 0, evidence_count: 0 },
    ]);
    // A skill is an entry, but not one the views of its space list.
    expect(await repo.listSpaceEntries(japanese.id)).toEqual([]);

    const intro = await repo.addSkillItem(hiragana, ' Présentation ');
    const a = await repo.addSkillItem(hiragana, 'あ');
    const i = await repo.addSkillItem(hiragana, 'い');
    expect(intro).toMatchObject({ skill_id: hiragana, label: 'Présentation', done: false });
    expect(await codeOf(repo.addSkillItem(hiragana, '  '))).toBe('invalid');

    const checked = await repo.updateSkillItem(intro.id, { done: true });
    expect(checked.done_at).not.toBeNull();
    await repo.updateSkillItem(a.id, { label: 'あ (a)' });
    await repo.reorderSkillItems(hiragana, [i.id, intro.id, a.id]);
    expect((await repo.listSkillItems(hiragana)).map((item) => [item.label, item.done])).toEqual([
      ['い', false],
      ['Présentation', true],
      ['あ (a)', false],
    ]);
    expect((await repo.updateSkillItem(intro.id, { done: false })).done_at).toBeNull();
    await repo.updateSkillItem(intro.id, { done: true });
    await repo.deleteSkillItem(i.id);
    expect(await codeOf(repo.deleteSkillItem(i.id))).toBe('not_found');

    // Evidence: a session linked to it; the level is the one chosen, on the user's day.
    const capture = await repo.createCapture('Révisé les hiragana.');
    const evidence = crypto.randomUUID();
    await fileWithAi({
      captureId: capture.id,
      rawText: 'Révisé les hiragana.',
      session: {
        space_id: japanese.id,
        date: '2026-12-16',
        duration_min: null,
        content: textToDoc('Révisé les hiragana.'),
        content_text: 'Révisé les hiragana.',
      },
      proposals: [
        {
          id: evidence,
          op: 'link',
          target_entry_id: hiragana,
          // The Librarian proposes evidence from step 3 lot 3; the base already applies it.
          payload: {
            from: { session: true },
            to: { entry_id: hiragana },
            kind: 'evidence_for' as 'mentions',
          },
          preview: {
            type_name: 'Compétence',
            title: 'Hiragana',
            fields: [],
            before: {},
            note: null,
          },
          reason: '',
          quote: null,
        },
      ],
    });
    await repo.decideProposals(capture.id, [evidence], {});
    await chooseLevel(hiragana, 2, '2026-12-16');
    expect((await repo.listSkills())[0]).toMatchObject({
      level: 2,
      items_done: 1,
      items_total: 2,
      evidence_count: 1,
    });
    expect((await repo.getEntry(hiragana))?.fields).toMatchObject({
      level: 2,
      level_set_at: '2026-12-16',
    });

    // In the trash, a skill leaves the list; deleted for good, its things to know go with it.
    await repo.trashEntry(kanji);
    expect((await repo.listSkills()).map((skill) => skill.id)).toEqual([hiragana]);
    await repo.trashEntry(hiragana);
    await repo.deleteEntryForever(hiragana);
    expect(await repo.listSkillItems(hiragana)).toEqual([]);
  });

  it('links skills as prerequisites and parts, and to goals, never in a loop', async () => {
    const japanese = await space('Japonais');
    const kana = await repo.createSkill({ spaceId: japanese.id, title: 'Kana' });
    const hiragana = await repo.createSkill({ spaceId: japanese.id, title: 'Hiragana' });
    const katakana = await repo.createSkill({ spaceId: japanese.id, title: 'Katakana' });
    const added = await repo.createGoals({
      titles: [' Lire un manga '],
      year: null,
      spaceId: japanese.id,
    });
    const goal = defined(added[0]);
    expect(await repo.listGoals()).toMatchObject([
      {
        id: goal,
        title: 'Lire un manga',
        status: 'open',
        year: null,
        target_date: null,
        space_ids: [japanese.id],
      },
    ]);

    const part = await repo.linkEntries(hiragana, kana, 'part_of');
    const before = await repo.linkEntries(hiragana, katakana, 'prerequisite_of');
    await repo.linkEntries(goal, katakana, 'related_to');
    expect(await codeOf(repo.linkEntries(katakana, hiragana, 'prerequisite_of'))).toBe('link_loop');
    // A plain entry linked to a skill is not part of the tree.
    const song = await type('Leçon');
    const lesson = await repo.createEntry({
      typeId: song.id,
      spaceIds: [japanese.id],
      title: 'Leçon 1',
    });
    await repo.linkEntries(lesson, hiragana, 'related_to');

    expect(
      (await repo.listSkillLinks()).map((link) => [link.from_id, link.to_id, link.kind]),
    ).toEqual([
      [hiragana, kana, 'part_of'],
      [hiragana, katakana, 'prerequisite_of'],
      [goal, katakana, 'related_to'],
    ]);
    await repo.removeLink(part);
    expect((await repo.listSkillLinks()).map((link) => link.id)).not.toContain(part);

    // The goal keeps its date and status as fields.
    await repo.updateEntry(goal, { fields: { status: 'reached', target_date: '2027-06-30' } });
    expect((await repo.listGoals())[0]).toMatchObject({
      status: 'reached',
      target_date: '2027-06-30',
    });

    // In the trash, a skill leaves the links.
    await repo.trashEntry(katakana);
    expect((await repo.listSkillLinks()).map((link) => link.id)).not.toContain(before);
  });

  it('adds the goals of a year in their order, in a space or in none', async () => {
    const japanese = await space('Japonais');
    const song = await type('Chanson');
    const titles = ['Passer le permis', 'Aller au Japon', 'Finir un jeu'];
    const ids = await repo.createGoals({ titles, year: 2027, spaceId: null });
    await repo.createGoals({ titles: ['Lire un manga'], year: 2027, spaceId: japanese.id });
    expect(
      (await repo.listGoals()).map((goal) => [goal.title, goal.status, goal.year, goal.space_ids]),
    ).toEqual([
      ...titles.map((title) => [title, 'open', 2027, []]),
      ['Lire un manga', 'open', 2027, [japanese.id]],
    ]);
    expect((await repo.listGoals()).slice(0, 3).map((goal) => goal.id)).toEqual(ids);

    // All of them or none.
    const refused = [
      { titles: [], year: 2027, spaceId: null },
      { titles: ['Courir', ' '], year: 2027, spaceId: null },
      { titles: ['Courir'], year: 2027, spaceId: crypto.randomUUID() },
    ];
    for (const input of refused) expect(await codeOf(repo.createGoals(input))).toBe('invalid');
    expect(await repo.listGoals()).toHaveLength(4);

    // A goal is an entry like another, but for its space: it may have none, and lose the last one.
    const permit = defined(ids[0]);
    expect((await repo.getEntry(permit))?.space_ids).toEqual([]);
    await repo.setEntrySpaces(permit, [japanese.id]);
    expect((await repo.getEntry(permit))?.space_ids).toEqual([japanese.id]);
    await repo.setEntrySpaces(permit, []);
    expect((await repo.getEntry(permit))?.space_ids).toEqual([]);

    // A space that goes leaves its goals; it stays while it is the only one of another entry.
    const note = await repo.createEntry({ typeId: song.id, spaceIds: [japanese.id] });
    expect(await codeOf(repo.deleteSpace(japanese.id))).toBe('space_not_empty');
    await repo.trashEntry(note);
    await repo.deleteEntryForever(note);
    await repo.deleteSpace(japanese.id);
    expect((await repo.listGoals()).map((goal) => goal.space_ids)).toEqual([[], [], [], []]);
  });

  it('creates a space with the goals it takes in, written before it', async () => {
    const japanese = await space('Japonais');
    const song = await type('Chanson');
    const [guitar, permit] = await repo.createGoals({
      titles: ['Apprendre la guitare', 'Passer le permis'],
      year: 2027,
      spaceId: null,
    });
    const [manga] = await repo.createGoals({
      titles: ['Lire un manga'],
      year: null,
      spaceId: japanese.id,
    });
    const note = await repo.createEntry({ typeId: song.id, spaceIds: [japanese.id] });
    const spacesOf = async (id: string | undefined) =>
      [...((await repo.getEntry(defined(id)))?.space_ids ?? [])].sort();

    // Empty: one goal of no space, one that stays in its own too; not an entry of another type.
    const empty = await repo.createSpace({ name: 'Guitare', color: 'pink', description: 'Folk' }, [
      defined(guitar),
      defined(manga),
      note,
      crypto.randomUUID(),
    ]);
    expect(empty).toMatchObject({ name: 'Guitare', color: 'pink', description: 'Folk' });
    expect(empty.position).toBeGreaterThan(japanese.position);
    expect(await spacesOf(guitar)).toEqual([empty.id]);
    expect(await spacesOf(manga)).toEqual([japanese.id, empty.id].sort());
    expect(await spacesOf(note)).toEqual([japanese.id]);
    expect(await spacesOf(permit)).toEqual([]);

    // Guided: with its types, and its goals.
    const guided = await repo.createSpaceWithTypes({
      space: { name: 'Conduite', color: null, description: null },
      types: [],
      typeIds: [song.id],
      views: [],
      goalIds: [defined(permit)],
    });
    expect(await spacesOf(permit)).toEqual([guided.id]);

    // Refused, it leaves the goals as they were.
    const before = (await repo.listSpaces()).length;
    expect(
      await codeOf(
        repo.createSpace({ name: ' ', color: null, description: null }, [defined(permit)]),
      ),
    ).toBe('invalid');
    expect(await spacesOf(permit)).toEqual([guided.id]);
    expect(await repo.listSpaces()).toHaveLength(before);
  });

  it('creates a guided space with its skills, things to know, units and prerequisites', async () => {
    const kana = crypto.randomUUID();
    const hiragana = crypto.randomUUID();
    const katakana = crypto.randomUUID();
    const japanese = await repo.createSpaceWithTypes({
      space: { name: 'Japonais', color: 'teal', description: null },
      types: [],
      typeIds: [],
      views: [],
      skills: [
        { id: kana, title: ' Kana ', items: ['Allongements', ' '], partOf: null, after: [] },
        { id: hiragana, title: 'Hiragana', items: ['présentation'], partOf: kana, after: [] },
        {
          id: katakana,
          title: 'Katakana',
          items: ['présentation', 'noms propres étrangers'],
          partOf: kana,
          after: [hiragana],
        },
      ],
    });
    const skills = await repo.listSkills();
    expect(
      skills.map((skill) => [skill.title, skill.items_total, skill.level, skill.space_ids]),
    ).toEqual([
      ['Kana', 1, 0, [japanese.id]],
      ['Hiragana', 1, 0, [japanese.id]],
      ['Katakana', 2, 0, [japanese.id]],
    ]);
    const id = (title: string) => skills.find((skill) => skill.title === title)?.id ?? '';
    expect((await repo.listSkillItems(id('Katakana'))).map((item) => item.label)).toEqual([
      'présentation',
      'noms propres étrangers',
    ]);
    expect(
      (await repo.listSkillLinks()).map((link) => [link.from_id, link.kind, link.to_id]),
    ).toEqual(
      expect.arrayContaining([
        [id('Hiragana'), 'part_of', id('Kana')],
        [id('Katakana'), 'part_of', id('Kana')],
        [id('Hiragana'), 'prerequisite_of', id('Katakana')],
      ]),
    );
    expect(await repo.listSkillLinks()).toHaveLength(3);
    // No evidence yet: the Librarian proposes it when a session is filed.
    expect(await repo.listSkillEvidence(id('Kana'))).toEqual([]);
  });

  it('knows when a skill was last worked on', async () => {
    const japanese = await space('Japonais');
    const kanji = await repo.createSkill({ spaceId: japanese.id, title: 'Kanji' });
    expect((await repo.listSkills())[0]?.last_worked_at).toBeNull();
    await chooseLevel(kanji, 1, '2026-12-01');
    expect((await repo.listSkills())[0]?.last_worked_at?.slice(0, 10)).toBe('2026-12-01');
    const item = await repo.addSkillItem(kanji, 'Les deux lectures');
    const checked = await repo.updateSkillItem(item.id, { done: true });
    expect((await repo.listSkills())[0]?.last_worked_at).toBe(checked.done_at);
  });

  it('lists the things to know not checked, of every skill, for the next step', async () => {
    const japanese = await space('Japonais');
    const hiragana = await repo.createSkill({ spaceId: japanese.id, title: 'Hiragana' });
    const kanji = await repo.createSkill({ spaceId: japanese.id, title: 'Kanji' });
    const a = await repo.addSkillItem(hiragana, 'あ');
    const i = await repo.addSkillItem(hiragana, 'い');
    const reading = await repo.addSkillItem(kanji, 'Les deux lectures');
    await repo.updateSkillItem(a.id, { done: true });
    const open = await repo.listOpenSkillItems();
    expect(open.map((item) => item.id).sort()).toEqual([i.id, reading.id].sort());
    expect(open.find((item) => item.id === i.id)).toMatchObject({
      skill_id: hiragana,
      label: 'い',
      done: false,
    });
  });

  it('keeps what the user said about the next step: turned off, ideas put aside', async () => {
    expect(await repo.getNextStepSettings()).toEqual({ off: false, snoozed: {}, done: {} });
    const settings = {
      off: true,
      snoozed: { 'item:1': '2026-12-16' },
      done: { 'difficulty:2:Em7 → G': '2026-12-15' },
    };
    await repo.saveNextStepSettings(settings);
    expect(await repo.getNextStepSettings()).toEqual(settings);
    // The AI settings stay as they were.
    expect((await repo.getAiSettings()).ai).toEqual({ enrich_off: [] });
  });

  it('reads the difficulties of a session, one line each', async () => {
    const guitar = await space('Guitare');
    const type = (await repo.listTypes()).find((one) => one.system_kind === 'session');
    const id = await repo.createEntry({ typeId: type?.id ?? '', spaceIds: [guitar.id] });
    await repo.updateEntry(id, {
      fields: { date: '2026-12-16', difficulties: 'Em7 → G\n\n  le barré ' },
    });
    expect((await repo.listSessions()).find((one) => one.id === id)?.difficulties).toEqual([
      'Em7 → G',
      'le barré',
    ]);
  });

  it('exports the things to know and brings them back with an import', async () => {
    const japanese = await space('Japonais');
    const kanji = await repo.createSkill({ spaceId: japanese.id, title: 'Kanji' });
    const intro = await repo.addSkillItem(kanji, 'Présentation');
    await repo.updateSkillItem(intro.id, { done: true });
    await repo.addSkillItem(kanji, 'Les deux lectures');
    const backup = await repo.exportTables();
    expect(backup.skill_items).toHaveLength(2);
    const plan = planExport(backup, '2026-12-16T09:00:00.000Z');
    expect(plan.texts.find((item) => item.path === 'fiches/Japonais/Kanji.md')?.text).toContain(
      '## Choses à savoir\n\n- [x] Présentation\n- [ ] Les deux lectures\n',
    );

    await repo.trashEntry(kanji);
    await repo.deleteEntryForever(kanji);
    const counts = await repo.importBackup('add', backup);
    expect(counts).toMatchObject({ entries: 1, skill_items: 2 });
    expect((await repo.listSkillItems(kanji)).map((item) => [item.label, item.done])).toEqual([
      ['Présentation', true],
      ['Les deux lectures', false],
    ]);
  });

  it('imports a YouTube playlist as a Source and its lessons, and gives the next one', async () => {
    const japanese = await space('Japonais');
    const playlist = {
      id: 'PLabcdefghij',
      title: 'Cours de japonais !',
      channel: 'Sensei',
      truncated: false,
      videos: [
        { video_id: 'aaaaaaaaaa1', title: 'Leçon 1', position: 1 },
        { video_id: 'aaaaaaaaaa2', title: 'Leçon 2', position: 2 },
      ],
    };
    const first = await repo.importPlaylist(japanese.id, playlist);
    expect(first).toMatchObject({ added: 2, kept: 0 });
    expect(await repo.getEntry(first.source_id)).toMatchObject({
      title: 'Cours de japonais !',
      fields: {
        source_kind: 'playlist',
        url: 'https://www.youtube.com/playlist?list=PLabcdefghij',
      },
      space_ids: [japanese.id],
    });
    const lessonType = (await repo.listTypes()).find((type) => type.id === first.type_id);
    expect(lessonType?.name).toBe('Leçon vidéo');
    expect((await repo.listViews(japanese.id)).map((view) => [view.type_id, view.layout])).toEqual([
      [first.type_id, 'gallery'],
    ]);
    const lessons = await repo.listSpaceEntries(japanese.id);
    expect(lessons.map((entry) => entry.title).sort()).toEqual(['Leçon 1', 'Leçon 2']);
    // Each video with its lesson, in order: to transcribe those chosen.
    expect(first.lessons).toEqual(
      ['aaaaaaaaaa1', 'aaaaaaaaaa2'].map((videoId, index) => ({
        video_id: videoId,
        entry_id: lessons.find((entry) => entry.title === `Leçon ${index + 1}`)?.id,
      })),
    );

    const [next] = await repo.listNextLessons();
    expect(next).toMatchObject({
      playlist_id: first.source_id,
      playlist_title: 'Cours de japonais !',
      space_ids: [japanese.id],
      lesson_title: 'Leçon 1',
      lesson_fields: { video: 'https://www.youtube.com/watch?v=aaaaaaaaaa1', ordre: 1, vue: false },
      remaining: 2,
    });
    await repo.updateEntry(defined(next).lesson_id, {
      fields: { ...defined(next).lesson_fields, vue: true },
    });
    expect((await repo.listNextLessons())[0]).toMatchObject({
      lesson_title: 'Leçon 2',
      remaining: 1,
    });

    // Importing again adds only the new videos, in the same Source.
    const again = await repo.importPlaylist(japanese.id, {
      ...playlist,
      videos: [...playlist.videos, { video_id: 'aaaaaaaaaa3', title: 'Leçon 3', position: 3 }],
    });
    expect(again).toMatchObject({ source_id: first.source_id, added: 1, kept: 2 });
    expect(again.lessons.slice(0, 2)).toEqual(first.lessons);
    expect(again.lessons[2]?.video_id).toBe('aaaaaaaaaa3');
    expect(await repo.listViews(japanese.id)).toHaveLength(1);

    expect(await codeOf(repo.importPlaylist(MISSING, playlist))).toBe('not_found');
  });

  it('imports one YouTube video as a lesson, once, with its description as notes', async () => {
    const japanese = await space('Japonais');
    const first = await repo.importVideo(japanese.id, {
      video_id: 'aaaaaaaaaa1',
      title: '  Les particules ',
      description: 'は et が',
    });
    expect(first.added).toBe(true);
    expect(await repo.getEntry(first.entry_id)).toMatchObject({
      title: 'Les particules',
      fields: { video: 'https://www.youtube.com/watch?v=aaaaaaaaaa1', vue: false },
      content_text: 'は et が',
      space_ids: [japanese.id],
    });
    expect((await repo.listTypes()).find((type) => type.id === first.type_id)?.name).toBe(
      'Leçon vidéo',
    );
    expect((await repo.listViews(japanese.id)).map((view) => [view.type_id, view.layout])).toEqual([
      [first.type_id, 'gallery'],
    ]);
    // Not a lesson of a playlist: no next lesson.
    expect(await repo.listNextLessons()).toEqual([]);

    const revisions = await space('Révisions');
    const again = await repo.importVideo(revisions.id, { video_id: 'aaaaaaaaaa1', title: 'Autre' });
    expect(again).toEqual({ ...first, added: false });
    expect((await repo.getEntry(first.entry_id))?.space_ids.sort()).toEqual(
      [japanese.id, revisions.id].sort(),
    );

    // The lesson of a playlist is the same one.
    const imported = await repo.importPlaylist(japanese.id, {
      id: 'PLabcdefghij',
      title: 'Cours',
      channel: null,
      truncated: false,
      videos: [{ video_id: 'aaaaaaaaaa1', title: 'Les particules', position: 1 }],
    });
    expect(imported).toMatchObject({ added: 0, kept: 1 });

    expect(await codeOf(repo.importVideo(japanese.id, { video_id: 'court', title: 'x' }))).toBe(
      'invalid',
    );
    expect(await codeOf(repo.importVideo(MISSING, { video_id: 'aaaaaaaaaa1', title: 'x' }))).toBe(
      'not_found',
    );
  });

  it('builds a path from a source: new skills or those already there, resources and links', async () => {
    const japanese = await space('Japonais');
    const imported = await repo.importPlaylist(japanese.id, {
      id: 'PLabcdefghij',
      title: 'Cours de japonais',
      channel: 'Sensei',
      truncated: false,
      videos: [
        { video_id: 'aaaaaaaaaa1', title: 'Les hiragana', position: 1, description: 'あ い う' },
        { video_id: 'aaaaaaaaaa2', title: 'Les katakana', position: 2 },
      ],
    });
    const lessons = await repo.listSpaceEntries(japanese.id);
    const first = defined(lessons.find((lesson) => lesson.title === 'Les hiragana'));
    const second = defined(lessons.find((lesson) => lesson.title === 'Les katakana'));
    // A description becomes the notes of its lesson.
    expect((await repo.getEntry(first.id))?.content_text).toBe('あ い う');
    expect((await repo.getEntry(second.id))?.content_text).toBe('');

    const kana = await repo.createSkill({ spaceId: japanese.id, title: 'Kana' });
    await repo.addSkillItem(kana, 'Lire les kana');
    const resource = (entryId: string) => ({
      entry_id: entryId,
      file_id: null,
      page: null,
      transcript_id: null,
      start_s: null,
      label: '',
    });
    const applied = await repo.applySourcePath(japanese.id, imported.source_id, [
      {
        id: 'k1',
        existing_id: null,
        title: ' Hiragana ',
        part_of: 's1',
        after: [],
        items: [
          {
            label: 'Lire あ, い, う',
            existing_item_id: null,
            resources: [resource(first.id), resource(first.id)],
            general: false,
          },
          { label: '  ', existing_item_id: null, resources: [], general: false },
          { label: 'Écrire son prénom', existing_item_id: null, resources: [], general: true },
        ],
      },
      {
        id: 'k2',
        existing_id: null,
        title: 'Katakana',
        part_of: 's1',
        after: ['k1'],
        items: [
          {
            label: 'Lire ア',
            existing_item_id: null,
            resources: [resource(MISSING)],
            general: false,
          },
        ],
      },
      {
        id: 's1',
        existing_id: kana,
        title: 'Kana',
        part_of: 'k1',
        after: [],
        items: [
          // The words of a thing to know already there: it gets the resource.
          {
            label: 'lire les KANA',
            existing_item_id: null,
            resources: [resource(second.id)],
            general: false,
          },
          {
            label: 'Les deux tables',
            existing_item_id: null,
            resources: [resource(second.id)],
            general: false,
          },
        ],
      },
    ]);
    expect(applied).toMatchObject({ created: 2, items: 4, resources: 3 });
    const [hiragana, katakana, same] = applied.skill_ids;
    expect(same).toBe(kana);

    expect(await repo.listSkillItems(defined(hiragana))).toMatchObject([
      {
        label: 'Lire あ, い, う',
        position: 0,
        resources: [{ entry_id: first.id, title: 'Les hiragana', seen: false, file_id: null }],
      },
      { label: 'Écrire son prénom', position: 1, resources: [] },
    ]);
    expect(await repo.listSkillItems(defined(katakana))).toMatchObject([
      { label: 'Lire ア', resources: [] },
    ]);
    // A thing to know already there is not added twice: it gets the resource.
    expect(await repo.listSkillItems(kana)).toMatchObject([
      { label: 'Lire les kana', resources: [{ entry_id: second.id }] },
      { label: 'Les deux tables', resources: [{ entry_id: second.id }] },
    ]);

    const links = (await repo.listSkillLinks()).map((l) => [l.from_id, l.to_id, l.kind]);
    expect(links).toEqual(
      expect.arrayContaining([
        [hiragana, kana, 'part_of'],
        [katakana, kana, 'part_of'],
        [hiragana, katakana, 'prerequisite_of'],
      ]),
    );
    // Kana in Hiragana would make a loop: it is left out.
    expect(links).not.toContainEqual([kana, hiragana, 'part_of']);
    expect(await repo.listSkills()).toHaveLength(3);

    // Another source extends the path: a page of exercises for a thing to know already there.
    const course = await type('Cours');
    const exercises = await repo.createEntry({
      typeId: course.id,
      spaceIds: [japanese.id],
      title: 'Exercices',
    });
    const pdf = await repo.addFile(
      exercises,
      new File(['%PDF-1.7 fake'], 'exercices.pdf', { type: 'application/pdf' }),
    );
    const [reading] = await repo.listSkillItems(defined(hiragana));
    const extended = await repo.applySourcePath(japanese.id, exercises, [
      {
        id: 'x1',
        existing_id: defined(hiragana),
        title: 'Hiragana',
        part_of: null,
        after: [],
        items: [
          {
            label: 'ignoré',
            existing_item_id: defined(reading).id,
            resources: [
              resource(first.id),
              {
                entry_id: exercises,
                file_id: pdf.id,
                page: 4,
                transcript_id: null,
                start_s: null,
                label: '',
              },
            ],
            general: false,
          },
        ],
      },
    ]);
    expect(extended).toMatchObject({ created: 0, items: 0, resources: 1 });
    expect((await repo.listSkillItems(defined(hiragana)))[0]?.resources).toMatchObject([
      { entry_id: first.id, file_id: null, page: null },
      {
        entry_id: exercises,
        title: 'Exercices',
        seen: null,
        file_id: pdf.id,
        file_name: 'exercices.pdf',
        file_kind: 'pdf',
        page: 4,
      },
    ]);

    // The lesson seen shows on its thing to know; in the trash, the resource is hidden; a file
    // deleted for good takes its pages away.
    await repo.updateEntry(first.id, { fields: { ...first.fields, vue: true } });
    expect((await repo.listSkillItems(defined(hiragana)))[0]?.resources[0]?.seen).toBe(true);
    await repo.trashEntry(first.id);
    expect((await repo.listSkillItems(defined(hiragana)))[0]?.resources.map((r) => r.page)).toEqual(
      [4],
    );
    await repo.deleteFile(pdf.id);
    expect((await repo.listSkillItems(defined(hiragana)))[0]?.resources).toEqual([]);

    expect(await codeOf(repo.applySourcePath(MISSING, imported.source_id, []))).toBe('not_found');
    expect(await codeOf(repo.applySourcePath(japanese.id, MISSING, []))).toBe('not_found');
  });

  it('keeps what YouTube and GitHub said about a link, the latest only', async () => {
    expect(await repo.listLinkPreviews('youtube', ['uHGShqcAHlQ'])).toEqual([]);
    await repo.saveLinkPreview({
      kind: 'youtube',
      ref: 'uHGShqcAHlQ',
      data: { status: 'ok', title: 'Bande-annonce', channel: 'Nintendo' },
    });
    await repo.saveLinkPreview({
      kind: 'youtube',
      ref: 'uHGShqcAHlQ',
      data: { status: 'ok', title: 'Bande-annonce 2', channel: 'Nintendo' },
    });
    await repo.saveLinkPreview({
      kind: 'github_repo',
      ref: 'vitejs/vite',
      data: { status: 'not_found' },
    });
    expect(await repo.listLinkPreviews('youtube', ['uHGShqcAHlQ', 'autre'])).toMatchObject([
      { kind: 'youtube', ref: 'uHGShqcAHlQ', data: { title: 'Bande-annonce 2' } },
    ]);
    expect(await repo.listLinkPreviews('github_repo', ['vitejs/vite'])).toMatchObject([
      { data: { status: 'not_found' } },
    ]);
  });

  async function trainingOf(id: string) {
    const training = await repo.getTraining(id);
    if (!training) throw new Error('Expected a training');
    return training;
  }

  /** A skill « Katakana » with ア and カ to know, and a reading training on them. */
  async function katakanaTraining() {
    const japanese = await space('Japonais');
    const skill = await repo.createSkill({ spaceId: japanese.id, title: 'Katakana' });
    const a = await repo.addSkillItem(skill, 'ア');
    const ka = await repo.addSkillItem(skill, 'カ');
    const trainingId = await repo.startTraining({
      spaceId: japanese.id,
      title: 'Reconnaissance : Katakana',
      format: 'recognition',
      generator: 'local',
      knowledge: 'base',
      targetIds: [skill],
      items: [
        {
          kind: 'recognition',
          prompt: { text: 'ア' },
          expected: { answers: ['a'] },
          targets: [a.id],
        },
        {
          kind: 'recognition',
          prompt: { text: 'カ' },
          expected: { answers: ['ka'] },
          targets: [ka.id],
        },
        { kind: 'recognition', prompt: { text: 'サ' }, expected: { answers: ['sa'] }, targets: [] },
      ],
    });
    return { japanese, skill, a, ka, trainingId };
  }

  it('starts a training with its exercises, and keeps the answers', async () => {
    const { japanese, skill, a, trainingId } = await katakanaTraining();
    const training = await trainingOf(trainingId);
    expect(training).toMatchObject({
      title: 'Reconnaissance : Katakana',
      space_ids: [japanese.id],
      format: 'recognition',
      generator: 'local',
      knowledge: 'base',
      status: 'in_progress',
      score: null,
      session_id: null,
      reviewed: false,
      target_ids: [skill],
      deleted: false,
    });
    expect(training.items.map((item) => [item.position, item.kind, item.prompt.text])).toEqual([
      [1, 'recognition', 'ア'],
      [2, 'recognition', 'カ'],
      [3, 'recognition', 'サ'],
    ]);
    expect(training.items[0]).toMatchObject({
      expected: { answers: ['a'] },
      targets: [a.id],
      answer: null,
      result: null,
      answered_at: null,
    });

    await repo.answerTrainingItem(defined(training.items[0]).id, { text: 'a' }, 'correct');
    const answered = (await trainingOf(trainingId)).items[0];
    expect(answered).toMatchObject({ answer: { text: 'a' }, result: 'correct' });
    expect(answered?.answered_at).not.toBeNull();

    // Not in the lists of the space: it is a system entry.
    expect(await repo.listSpaceEntries(japanese.id)).toEqual([]);
    expect(await repo.getTraining(MISSING)).toBeNull();
    expect(await repo.getTraining(skill)).toBeNull();
    expect(await repo.getTraining('pas-un-id')).toBeNull();
  });

  it("keeps what the AI wrote: the difficulty, the citations, and a challenge's screenshot", async () => {
    const guitar = await space('Guitare');
    const lessonType = await repo.createType({ name: 'Cours', icon: null, fields: [] });
    const lesson = await repo.createEntry({ typeId: lessonType.id, spaceIds: [guitar.id] });
    const trainingId = await repo.startTraining({
      spaceId: guitar.id,
      title: 'Défi : Em7 et G',
      format: 'practical',
      generator: 'ai',
      knowledge: 'base_general',
      difficulty: 'hard',
      targetIds: [lesson],
      items: [
        {
          kind: 'practical',
          prompt: { text: 'Enchaîne Em7 et G.', general: true },
          expected: { answer: 'Sans couper le son.' },
          rubric: 'Sans couper le son.',
          targets: [lesson],
          citations: [{ entry_id: lesson, label: 'Cours', page: 2 }],
        },
      ],
    });
    const training = await trainingOf(trainingId);
    expect(training).toMatchObject({
      generator: 'ai',
      knowledge: 'base_general',
      difficulty: 'hard',
    });
    const item = defined(training.items[0]);
    expect(item.citations).toEqual([{ entry_id: lesson, label: 'Cours', page: 2 }]);
    expect(item.answer_file_id).toBeNull();

    const shot = await repo.addFile(
      trainingId,
      new File(['png'], 'main.png', { type: 'image/png' }),
    );
    await repo.answerTrainingItem(
      item.id,
      { text: 'Presque', link: 'https://example.com/v' },
      'partial',
      shot.id,
    );
    expect((await trainingOf(trainingId)).items[0]).toMatchObject({
      answer: { text: 'Presque', link: 'https://example.com/v' },
      result: 'partial',
      answer_file_id: shot.id,
    });
  });

  it('keeps answers waiting for the AI, then its correction, once, with the photo read', async () => {
    const japanese = await space('Japonais');
    const trainingId = await repo.startTraining({
      spaceId: japanese.id,
      title: 'Phrases',
      format: 'translation',
      generator: 'ai',
      knowledge: 'base',
      targetIds: [],
      items: ['ねこがねる', 'さくら', 'あめ'].map((answer) => ({
        kind: 'translation' as const,
        prompt: { text: `Traduis : ${answer}` },
        expected: { answer },
        rubric: 'Le sens.',
        targets: [],
      })),
    });
    const [typed, paper, left] = (await trainingOf(trainingId)).items.map((item) => item.id);
    await repo.answerTrainingItem(defined(typed), { text: 'neko wa neru' }, null);
    await repo.answerTrainingItem(defined(paper), { text: '', paper: true }, null);
    const waiting = await trainingOf(trainingId);
    expect(waiting.items[0]).toMatchObject({
      answer: { text: 'neko wa neru' },
      result: null,
      answered_at: null,
      feedback: null,
    });
    expect(waiting.items[1]?.answer).toEqual({ text: '', paper: true });

    const photo = await repo.addFile(
      trainingId,
      new File(['jpeg'], 'feuille.jpg', { type: 'image/jpeg' }),
    );
    const corrected = await repo.correctTraining(trainingId, [
      {
        item_id: defined(typed),
        result: 'partial',
        feedback: 'Avec が.',
        read: null,
        file_id: null,
      },
      {
        item_id: defined(paper),
        result: 'correct',
        feedback: null,
        read: 'さくら',
        file_id: photo.id,
      },
      { item_id: defined(paper), result: 'wrong', feedback: 'Twice', read: null, file_id: null },
    ]);
    expect(corrected).toBe(2);
    const training = await trainingOf(trainingId);
    expect(training.items[0]).toMatchObject({ result: 'partial', feedback: 'Avec が.' });
    expect(training.items[0]?.answered_at).not.toBeNull();
    expect(training.items[1]).toMatchObject({
      result: 'correct',
      feedback: null,
      answer: { text: '', paper: true, read: 'さくら' },
      answer_file_id: photo.id,
    });
    expect(training.items[2]?.result).toBeNull();
    // Corrected already: stays as it is.
    expect(
      await repo.correctTraining(trainingId, [
        { item_id: defined(typed), result: 'wrong', feedback: null, read: null, file_id: null },
        { item_id: defined(left), result: 'skipped', feedback: null, read: null, file_id: null },
      ]),
    ).toBe(1);
    expect((await trainingOf(trainingId)).items[0]?.result).toBe('partial');

    await repo.finishTraining(trainingId, { date: '2026-12-22', durationMin: 5 });
    expect(await codeOf(repo.correctTraining(trainingId, []))).toBe('training_done');
  });

  it('refuses a training without exercises or in a missing space', async () => {
    const japanese = await space('Japonais');
    const input = {
      spaceId: japanese.id,
      title: 'Vide',
      format: 'recognition' as const,
      generator: 'local' as const,
      knowledge: 'base' as const,
      targetIds: [],
      items: [],
    };
    expect(await codeOf(repo.startTraining(input))).toBe('invalid');
    const item = {
      kind: 'recognition' as const,
      prompt: { text: 'ア' },
      expected: {},
      targets: [],
    };
    expect(await codeOf(repo.startTraining({ ...input, items: [item], title: ' ' }))).toBe(
      'invalid',
    );
    expect(await codeOf(repo.startTraining({ ...input, items: [item], spaceId: MISSING }))).toBe(
      'invalid',
    );
  });

  it('finishes a training once: the score, and a session that tells it', async () => {
    const { japanese, skill, trainingId } = await katakanaTraining();
    const [first, second] = (await trainingOf(trainingId)).items;
    await repo.answerTrainingItem(defined(first).id, { text: 'a' }, 'correct');
    await repo.answerTrainingItem(defined(second).id, { text: 'ta' }, 'wrong');

    const sessionId = await repo.finishTraining(trainingId, { date: '2026-12-21', durationMin: 4 });
    const training = await trainingOf(trainingId);
    expect(training).toMatchObject({ status: 'done', score: 33, session_id: sessionId });
    expect(training.items.map((item) => item.result)).toEqual(['correct', 'wrong', 'skipped']);

    const session = defined(await repo.getEntry(sessionId));
    expect(session).toMatchObject({
      fields: { date: '2026-12-21', duration_min: 4 },
      content_text: 'Entraînement Reconnaissance : Katakana : 1 sur 3 juste.',
      space_ids: [japanese.id],
    });
    expect(await repo.listSessions()).toMatchObject([
      { id: sessionId, date: '2026-12-21', duration_min: 4 },
    ]);
    expect(
      (await repo.listEntryLinks(sessionId)).some(
        (link) => link.entry_id === trainingId && link.kind === 'mentions',
      ),
    ).toBe(true);

    expect(
      await codeOf(repo.finishTraining(trainingId, { date: '2026-12-21', durationMin: 4 })),
    ).toBe('training_done');
    expect(
      await codeOf(repo.answerTrainingItem(defined(second).id, { text: 'ka' }, 'correct')),
    ).toBe('training_done');
    expect(await repo.listSkillEvidence(skill)).toEqual([]);
  });

  it('keeps the review once: the session proves the skill and the things to know checked', async () => {
    const { skill, a, ka, trainingId } = await katakanaTraining();
    const [first] = (await trainingOf(trainingId)).items;
    await repo.answerTrainingItem(defined(first).id, { text: 'a' }, 'correct');
    const sessionId = await repo.finishTraining(trainingId, {
      date: '2026-12-21',
      durationMin: null,
    });
    expect(await fieldsOf(sessionId)).toEqual({ date: '2026-12-21' });

    await repo.reviewTraining(trainingId, { skillIds: [skill], itemIds: [a.id] });
    expect(await repo.listSkillEvidence(skill)).toMatchObject([
      {
        entry_id: sessionId,
        system_kind: 'session',
        day: '2026-12-21',
        note: 'Entraînement : 1 sur 3 juste.',
      },
    ]);
    expect(
      (await repo.listSkillItems(skill)).map((item) => [
        item.id,
        item.done,
        item.evidence_entry_id,
      ]),
    ).toEqual([
      [a.id, true, sessionId],
      [ka.id, false, null],
    ]);
    expect((await trainingOf(trainingId)).reviewed).toBe(true);
    expect(await codeOf(repo.reviewTraining(trainingId, { skillIds: [], itemIds: [] }))).toBe(
      'training_done',
    );
  });

  it('lets the training prove the skill when its session went to the trash', async () => {
    const { skill, trainingId } = await katakanaTraining();
    const sessionId = await repo.finishTraining(trainingId, { date: '2026-12-21', durationMin: 2 });
    await repo.trashEntry(sessionId);
    await repo.reviewTraining(trainingId, { skillIds: [skill], itemIds: [] });
    expect(await repo.listSkillEvidence(skill)).toMatchObject([
      { entry_id: trainingId, note: 'Entraînement : 0 sur 3 juste.' },
    ]);
  });

  it('exports the exercises and brings them back with an import', async () => {
    const { trainingId } = await katakanaTraining();
    const tables = await repo.exportTables();
    expect(tables.training_items).toHaveLength(3);
    await repo.importBackup('replace', tables);
    expect((await trainingOf(trainingId)).items.map((item) => item.prompt.text)).toEqual([
      'ア',
      'カ',
      'サ',
    ]);
  });

  it('keeps the page each value found on the web comes from, and drops it when the value changes', async () => {
    const games = await space('Jeux');
    const game = await type('Jeu', [
      { key: 'prix', label: 'Prix', kind: 'number', unit: '€', web_fillable: true },
      { key: 'duree', label: 'Durée moyenne', kind: 'duration', web_fillable: true },
    ]);
    const celeste = await repo.createEntry({
      typeId: game.id,
      spaceIds: [games.id],
      title: 'Celeste',
    });
    const pages = {
      price: { url: 'https://www.nintendo.com/fr-fr/celeste', date: '2026-12-24' },
      length: { url: 'https://howlongtobeat.com/game/42818', date: '2026-12-24' },
      again: { url: 'https://howlongtobeat.com/game/42818?v=2', date: '2026-12-25' },
    };
    let day = 13;
    // A change proposed through the connector, applied as the user accepts it.
    async function propose(fields: Record<string, unknown>) {
      const capture = await repo.createCapture('Celeste');
      const id = crypto.randomUUID();
      day += 1;
      await fileWithAi({
        captureId: capture.id,
        rawText: 'Celeste',
        session: {
          space_id: games.id,
          date: `2026-12-${day}`,
          duration_min: null,
          content: textToDoc('Celeste'),
          content_text: 'Celeste',
        },
        proposals: [
          {
            id,
            op: 'update_entry',
            target_entry_id: celeste,
            payload: { fields },
            preview: { title: 'Celeste', type_name: 'Jeu', fields: [], before: {}, note: null },
            reason: '',
            quote: null,
          },
        ],
      });
      await repo.decideProposals(capture.id, [id], {});
    }

    await propose({ prix: 20, duree: 480, _sources: { prix: pages.price, duree: pages.length } });
    expect(await fieldsOf(celeste)).toEqual({
      prix: 20,
      duree: 480,
      _sources: { prix: pages.price, duree: pages.length },
    });
    // A price given without a page loses the old one; a new length keeps its own.
    await propose({ prix: 15, duree: 500, _sources: { duree: pages.again } });
    expect(await fieldsOf(celeste)).toEqual({
      prix: 15,
      duree: 500,
      _sources: { duree: pages.again },
    });
    await propose({ duree: 510 });
    expect(await fieldsOf(celeste)).toEqual({ prix: 15, duree: 510 });
  });
}
