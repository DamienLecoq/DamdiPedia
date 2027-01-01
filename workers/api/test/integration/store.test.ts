import {
  emptyDays,
  type AiProvider,
  type ApiConfig,
  type Database,
  type Json,
} from '@damdipedia/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { enrichEntry } from '../../src/entry/enrich';
import { rewriteEntry } from '../../src/entry/rewrite';
import { createFileRows } from '../../src/files/rows';
import { fileCaptureWithAi, LibrarianError } from '../../src/librarian/file';
import { createSupabaseStore, StoreError, type LibrarianStore } from '../../src/librarian/store';
import { createMcpServer } from '../../src/mcp/tools';
import { a1Answer, A1_TEXT, MORCEAU_FIELDS, NOW } from '../fixtures';

// The Librarian's reads and writes against the local Supabase, as a signed-in user. Given by
// `npm run test:integration` (`npx supabase start` first); without them, these tests are skipped.
const url = import.meta.env.SUPABASE_TEST_URL ?? '';
const publishableKey = import.meta.env.SUPABASE_TEST_PUBLISHABLE_KEY ?? '';
const secretKey = import.meta.env.SUPABASE_TEST_SECRET_KEY ?? '';
const configured = url !== '' && publishableKey !== '' && secretKey !== '';

const options = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};

interface Account {
  client: SupabaseClient<Database>;
  store: LibrarianStore;
  cleanup: () => Promise<void>;
}

const config = {
  SUPABASE_URL: url,
  SUPABASE_PUBLISHABLE_KEY: publishableKey,
  ALLOWED_ORIGINS: [],
  GEMINI_API_KEY: 'unused',
  GEMINI_MODEL: 'unused',
} satisfies ApiConfig;

async function newAccount(): Promise<Account> {
  const admin = createClient<Database>(url, secretKey, options);
  const email = `librarian-${crypto.randomUUID()}@example.test`;
  const password = crypto.randomUUID();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const userId = created.data.user.id;

  const client = createClient<Database>(url, publishableKey, options);
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;

  return {
    client,
    store: createSupabaseStore(config, signedIn.data.session.access_token),
    cleanup: async () => {
      const deleted = await admin.auth.admin.deleteUser(userId);
      if (deleted.error) throw deleted.error;
    },
  };
}

function ok<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error) throw new Error(JSON.stringify(result.error));
  if (result.data === null || result.data === undefined) throw new Error('empty response');
  return result.data;
}

function noError(result: { error: unknown }): void {
  if (result.error) throw new Error(JSON.stringify(result.error));
}

/** The base of annex A1: Guitare (and an archived space), Morceau, Wonderwall, the capture. */
async function seed(client: SupabaseClient<Database>) {
  const guitare = ok(
    await client.from('spaces').insert({ name: 'Guitare', position: 1 }).select('id').single(),
  ).id;
  ok(
    await client
      .from('spaces')
      .insert({ name: 'Ancien', position: 2, archived_at: new Date().toISOString() })
      .select('id')
      .single(),
  );
  const japonais = ok(
    await client.from('spaces').insert({ name: 'Japonais', position: 3 }).select('id').single(),
  ).id;
  const morceau = ok(
    await client
      .from('entry_types')
      .insert({ name: 'Morceau', fields: MORCEAU_FIELDS as unknown as NonNullable<Json> })
      .select('id')
      .single(),
  ).id;
  const wonderwall = ok(
    await client.rpc('create_entry', {
      p_type_id: morceau,
      p_space_ids: [guitare],
      p_title: 'Wonderwall',
      p_fields: { statut: 'en_cours' },
    }),
  );
  const capture = ok(
    await client.from('captures').insert({ raw_text: A1_TEXT }).select('id').single(),
  ).id;
  return { guitare, japonais, morceau, wonderwall, capture };
}

function answeringAi(): AiProvider {
  return {
    generateText: () => Promise.reject(new Error('not used')),
    generateStructured: () =>
      Promise.resolve({
        data: a1Answer(),
        model: 'gemini-test-001',
        usage: { inputTokens: 900, outputTokens: 300 },
      }),
  };
}

describe.skipIf(!configured)('Librarian store (local Supabase)', () => {
  it('reads what the capture may talk about, as the user', async () => {
    const account = await newAccount();
    try {
      const ids = await seed(account.client);
      const { store } = account;

      expect(await store.getCapture(ids.capture)).toEqual({
        id: ids.capture,
        raw_text: A1_TEXT,
        status: 'new',
      });
      expect((await store.listSpaces()).map((space) => space.name)).toEqual([
        'Guitare',
        'Japonais',
      ]);
      const types = await store.listTypes();
      expect(types).toHaveLength(1);
      expect(types[0]).toMatchObject({
        id: ids.morceau,
        name: 'Morceau',
        space_ids: [ids.guitare],
      });
      expect(types[0]?.fields.map((def) => def.key)).toEqual(MORCEAU_FIELDS.map((def) => def.key));

      const found = await store.searchEntries(A1_TEXT, { limit: 12, any: true });
      expect(found.map((row) => row.title)).toEqual(['Wonderwall']);
      expect(found[0]?.fields).toEqual({ statut: 'en_cours' });
      expect(await store.searchEntries('Wonderwall', { limit: 5, any: false })).toHaveLength(1);
      expect((await store.recentEntries(8)).map((row) => row.id)).toEqual([ids.wonderwall]);
      expect(await store.entrySpaces([ids.wonderwall])).toEqual(
        new Map([[ids.wonderwall, [ids.guitare]]]),
      );
    } finally {
      await account.cleanup();
    }
  });

  it('files a capture, and the proposals apply as the review screen sends them', async () => {
    const account = await newAccount();
    try {
      const ids = await seed(account.client);
      const { client, store } = account;

      const filed = await fileCaptureWithAi(
        { ai: answeringAi(), store, model: 'gemini-test', newId: () => crypto.randomUUID() },
        { capture_id: ids.capture, now: NOW, space_hint: null },
      );
      expect(filed.proposals).toBe(4);

      const capture = ok(
        await client
          .from('captures')
          .select('status, mode, session_entry_id')
          .eq('id', ids.capture)
          .single(),
      );
      expect(capture).toEqual({
        status: 'proposed',
        mode: 'ai',
        session_entry_id: filed.session_id,
      });
      const session = ok(
        await client
          .from('entries')
          .select('fields, raw_text, content_text, entry_spaces(space_id)')
          .eq('id', filed.session_id)
          .single(),
      );
      expect(session.fields).toEqual({ date: '2026-12-13', duration_min: 45 });
      expect(session.raw_text).toBe(A1_TEXT);
      expect(session.content_text).toContain('Hotel California');
      expect(session.entry_spaces).toEqual([{ space_id: ids.guitare }]);
      const usage = ok(await client.from('ai_usage').select('feature, model, ok'));
      expect(usage).toEqual([{ feature: 'librarian', model: 'gemini-test-001', ok: true }]);

      const proposals = ok(
        await client
          .from('ai_proposals')
          .select('id, op, status')
          .eq('capture_id', ids.capture)
          .order('position'),
      );
      expect(proposals.map((proposal) => [proposal.op, proposal.status])).toEqual([
        ['update_entry', 'pending'],
        ['create_entry', 'pending'],
        ['link', 'pending'],
        ['link', 'pending'],
      ]);

      const decided = await client.rpc('decide_proposals', {
        p_capture_id: ids.capture,
        p_accepted: proposals.map((proposal) => proposal.id),
      });
      expect(decided.error).toBeNull();
      const wonderwall = ok(
        await client.from('entries').select('fields').eq('id', ids.wonderwall).single(),
      );
      expect(wonderwall.fields).toEqual({
        statut: 'appris',
        capo: 2,
        grattage: '↓ ↓↑ ↑↓↑',
        bpm: 87,
      });
      const hotel = ok(
        await client
          .from('entries')
          .select('id, title, fields, content_text, entry_spaces(space_id)')
          .eq('title', 'Hotel California')
          .single(),
      );
      expect(hotel).toMatchObject({
        fields: { statut: 'a_apprendre' },
        content_text: 'Conseillé par un ami.',
        entry_spaces: [{ space_id: ids.guitare }],
      });
      const relations = ok(
        await client.from('relations').select('from_id, to_id, kind').order('created_at'),
      );
      expect(relations).toHaveLength(2);
      expect(relations.every((relation) => relation.from_id === filed.session_id)).toBe(true);
      expect(new Set(relations.map((relation) => relation.to_id))).toEqual(
        new Set([ids.wonderwall, hotel.id]),
      );
    } finally {
      await account.cleanup();
    }
  });

  it('refuses a capture filed or changed meanwhile', async () => {
    const account = await newAccount();
    try {
      const ids = await seed(account.client);
      const { client, store } = account;
      const deps = {
        ai: answeringAi(),
        store,
        model: 'gemini-test',
        newId: () => crypto.randomUUID(),
      };
      const request = { capture_id: ids.capture, now: NOW, space_hint: null };
      await fileCaptureWithAi(deps, request);
      const again = await fileCaptureWithAi(deps, request).catch((error: unknown) => error);
      expect(again).toBeInstanceOf(LibrarianError);
      expect((again as LibrarianError).code).toBe('capture_filed');

      const other = ok(
        await client.from('captures').insert({ raw_text: 'Texte lu' }).select('id').single(),
      ).id;
      const changed = await store
        .fileWithAi({
          captureId: other,
          rawText: 'Texte changé',
          session: {
            space_id: ids.guitare,
            date: '2026-12-13',
            duration_min: null,
            content: null,
            content_text: '',
          },
          proposals: [],
        })
        .catch((error: unknown) => error);
      expect(changed).toBeInstanceOf(StoreError);
      expect((changed as StoreError).code).toBe('capture_changed');
    } finally {
      await account.cleanup();
    }
  });

  it('follows the settings, then enriches and rewrites an entry (lot 4)', async () => {
    const account = await newAccount();
    try {
      const ids = await seed(account.client);
      const { client, store } = account;
      noError(await client.rpc('set_ai_profile_notes', { p_notes: 'Guitare depuis deux ans.' }));
      expect(await store.getProfile()).toBe('Guitare depuis deux ans.');
      // The levels of the skills come first (step 3 lot 1), a skill in the trash left out.
      const skillType = ok(
        await client.from('entry_types').select('id').eq('system_kind', 'skill').single(),
      ).id;
      const kana = ok(
        await client.rpc('create_entry', {
          p_type_id: skillType,
          p_space_ids: [ids.japonais],
          p_title: 'Hiragana',
        }),
      );
      noError(
        await client.rpc('set_skill_level', { p_skill_id: kana, p_level: 2, p_day: '2026-12-16' }),
      );
      const old = ok(
        await client.rpc('create_entry', {
          p_type_id: skillType,
          p_space_ids: [ids.guitare],
          p_title: 'Barrés',
        }),
      );
      noError(
        await client.from('entries').update({ deleted_at: new Date().toISOString() }).eq('id', old),
      );
      expect(await store.getProfile()).toBe(
        'Niveaux, par espace :\n- Japonais : Hiragana (en cours)\nGuitare depuis deux ans.',
      );
      noError(
        await client
          .from('entries')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', kana),
      );
      noError(
        await client.rpc('save_ai_settings', {
          p_validation: { create_entry: 'auto', link: 'auto' },
        }),
      );

      // Creating and linking are automatic: only the change to Wonderwall waits.
      const filed = await fileCaptureWithAi(
        { ai: answeringAi(), store, model: 'gemini-test', newId: () => crypto.randomUUID() },
        { capture_id: ids.capture, now: NOW, space_hint: null },
      );
      expect(filed).toMatchObject({ proposals: 4, pending: 1 });
      expect(
        ok(await client.from('entries').select('title').eq('title', 'Hotel California')),
      ).toHaveLength(1);

      const entry = await store.getEntry(ids.wonderwall);
      expect(entry).toMatchObject({ title: 'Wonderwall', type_name: 'Morceau', system_kind: null });
      expect(entry?.type_fields.map((def) => def.key)).toContain('capo');
      const links = await store.entryLinks(ids.wonderwall);
      expect(links).toHaveLength(1);
      expect(links[0]).toMatchObject({
        entry_id: filed.session_id,
        kind: 'mentions',
        outgoing: false,
      });
      expect(links[0]?.excerpt).toContain('Wonderwall');

      // Étoffer: the capo is in the session, the AI proposes it, the user validates.
      const enrichAi: AiProvider = {
        generateText: () => Promise.reject(new Error('not used')),
        generateStructured: () =>
          Promise.resolve({
            data: {
              fields: [{ key: 'capo', value: '2', quote: 'capo 2', reason: 'Dit dans ta séance' }],
              links: [],
            },
            model: 'gemini-test-001',
            usage: { inputTokens: 100, outputTokens: 20 },
          }),
      };
      const deps = { ai: enrichAi, store, model: 'gemini-test', newId: () => crypto.randomUUID() };
      const enriched = await enrichEntry(deps, { entry_id: ids.wonderwall, now: NOW });
      expect(enriched).toMatchObject({ applied: 0, pending: 1 });
      noError(
        await client.rpc('decide_entry_proposals', {
          p_ids: enriched.ids,
          p_accepted: enriched.ids,
        }),
      );
      const wonderwall = ok(
        await client.from('entries').select('fields').eq('id', ids.wonderwall).single(),
      );
      expect(wonderwall.fields).toMatchObject({ capo: 2 });

      // Rewriting: the clean text replaces the notes, the words as typed stay beside them.
      const notes = 'jouer avec capo 2 sinon ca sonne faux, travailler le passage em7 g';
      noError(
        await client
          .from('entries')
          .update({
            content: {
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: notes }] }],
            },
            content_text: notes,
          })
          .eq('id', ids.wonderwall),
      );
      const rewriteAi: AiProvider = {
        generateText: () => Promise.reject(new Error('not used')),
        generateStructured: () =>
          Promise.resolve({
            data: {
              already_clean: false,
              blocks: [
                { kind: 'bullet', text: 'Jouer avec un capo en 2, sinon ça sonne faux.' },
                { kind: 'bullet', text: 'Travailler le passage Em7 → G.' },
              ],
            },
            model: 'gemini-test-001',
            usage: { inputTokens: 100, outputTokens: 20 },
          }),
      };
      const rewritten = await rewriteEntry(
        { ...deps, ai: rewriteAi },
        { entry_id: ids.wonderwall, now: NOW },
      );
      expect(rewritten).toMatchObject({ pending: 1 });
      noError(
        await client.rpc('decide_entry_proposals', {
          p_ids: rewritten.ids,
          p_accepted: rewritten.ids,
        }),
      );
      const clean = ok(
        await client
          .from('entries')
          .select('content_text, raw_text')
          .eq('id', ids.wonderwall)
          .single(),
      );
      expect(clean).toEqual({
        content_text:
          'Jouer avec un capo en 2, sinon ça sonne faux.\nTravailler le passage Em7 → G.',
        raw_text: notes,
      });

      const usage = ok(await client.rpc('ai_usage_today'));
      expect(JSON.stringify(usage)).toContain('"feature":"enrich"');
    } finally {
      await account.cleanup();
    }
  });

  it('proposes evidence and things to check for a skill, applied and undone (step 3)', async () => {
    const account = await newAccount();
    try {
      const ids = await seed(account.client);
      const { client, store } = account;
      const skillType = ok(
        await client.from('entry_types').select('id').eq('system_kind', 'skill').single(),
      ).id;
      const skill = ok(
        await client.rpc('create_entry', {
          p_type_id: skillType,
          p_space_ids: [ids.guitare],
          p_title: 'Changements d’accords',
          p_fields: { level: 0 },
        }),
      );
      const items = ok(
        await client
          .from('skill_items')
          .insert([
            { skill_id: skill, label: 'Em7 → G', position: 0, done: false },
            { skill_id: skill, label: 'C → G', position: 1, done: false },
            { skill_id: skill, label: 'D → A', position: 2, done: true },
          ])
          .select('id, label'),
      );
      const itemId = (label: string) => items.find((item) => item.label === label)?.id;

      // The Librarian reads the things to know not checked yet.
      expect(await store.listSkills(30, 15)).toEqual([
        {
          id: skill,
          title: 'Changements d’accords',
          space_ids: [ids.guitare],
          items: [
            { id: itemId('Em7 → G'), label: 'Em7 → G' },
            { id: itemId('C → G'), label: 'C → G' },
          ],
        },
      ]);

      const ai: AiProvider = {
        generateText: () => Promise.reject(new Error('not used')),
        generateStructured: () =>
          Promise.resolve({
            data: a1Answer({
              session: { ...a1Answer().session, difficulties: ['passage Em7 → G'] },
              evidence: [
                {
                  skill: 'k1',
                  note: 'Difficulté sur le passage Em7 → G.',
                  reason: 'travaillé',
                  quote: 'Je bloque encore sur le passage Em7 → G',
                },
              ],
              checks: [{ item: 'k1.2', reason: 'acquis', quote: '' }],
            }),
            model: 'gemini-test-001',
            usage: { inputTokens: 900, outputTokens: 300 },
          }),
      };
      const filed = await fileCaptureWithAi(
        { ai, store, model: 'gemini-test', newId: () => crypto.randomUUID() },
        { capture_id: ids.capture, now: NOW, space_hint: null },
      );
      const session = ok(
        await client.from('entries').select('fields').eq('id', filed.session_id).single(),
      );
      expect(session.fields).toEqual({
        date: '2026-12-13',
        duration_min: 45,
        difficulties: 'passage Em7 → G',
      });

      const proposals = ok(
        await client
          .from('ai_proposals')
          .select('id, op, status')
          .eq('capture_id', ids.capture)
          .order('position'),
      );
      expect(proposals.map((proposal) => proposal.op)).toEqual([
        'update_entry',
        'create_entry',
        'add_evidence',
        'check_item',
        'link',
        'link',
      ]);
      noError(
        await client.rpc('decide_proposals', {
          p_capture_id: ids.capture,
          p_accepted: proposals.map((proposal) => proposal.id),
        }),
      );

      const evidence = ok(await client.rpc('skill_evidence', { p_skill_id: skill }));
      expect(evidence).toEqual([
        expect.objectContaining({
          entry_id: filed.session_id,
          system_kind: 'session',
          day: '2026-12-13',
          note: 'Difficulté sur le passage Em7 → G.',
          space_ids: [ids.guitare],
        }),
      ]);
      const checked = ok(
        await client.from('skill_items').select('label, done, evidence_entry_id').order('position'),
      );
      expect(checked).toEqual([
        { label: 'Em7 → G', done: false, evidence_entry_id: null },
        { label: 'C → G', done: true, evidence_entry_id: filed.session_id },
        { label: 'D → A', done: true, evidence_entry_id: null },
      ]);

      // Undone, everything is as before.
      noError(await client.rpc('undo_decisions', { p_capture_id: ids.capture }));
      expect(ok(await client.rpc('skill_evidence', { p_skill_id: skill }))).toEqual([]);
      const undone = ok(
        await client
          .from('skill_items')
          .select('label, done, done_at')
          .eq('label', 'C → G')
          .single(),
      );
      expect(undone).toEqual({ label: 'C → G', done: false, done_at: null });
    } finally {
      await account.cleanup();
    }
  });

  it('gives the Memory its reads: search, sessions, tree, every type (step 4 lot 1)', async () => {
    const account = await newAccount();
    try {
      const ids = await seed(account.client);
      const { client, store } = account;
      const typeOf = async (kind: string) =>
        ok(await client.from('entry_types').select('id').eq('system_kind', kind).single()).id;
      const skillType = await typeOf('skill');
      const sessionType = await typeOf('session');
      const skill = async (title: string, level: number) =>
        ok(
          await client.rpc('create_entry', {
            p_type_id: skillType,
            p_space_ids: [ids.japonais],
            p_title: title,
            p_fields: { level },
          }),
        );
      const hiragana = await skill('Hiragana', 3);
      const katakana = await skill('Katakana', 1);
      noError(
        await client.from('skill_items').insert([
          { skill_id: katakana, label: 'ア行', position: 0, done: true },
          { skill_id: katakana, label: 'règles de katakanisation', position: 1, done: false },
        ]),
      );
      ok(
        await client.rpc('link_entries', {
          p_from: hiragana,
          p_to: katakana,
          p_kind: 'prerequisite_of',
        }),
      );
      const session = async (day: string, text: string) => {
        const id = ok(
          await client.rpc('create_entry', {
            p_type_id: sessionType,
            p_space_ids: [ids.japonais],
            p_title: `Séance du ${day}`,
            p_fields: { date: day, difficulties: 'ツ et シ' },
          }),
        );
        noError(await client.from('entries').update({ content_text: text }).eq('id', id));
        return id;
      };
      const older = await session('2026-12-01', 'Lu la ligne カ en katakana.');
      const newer = await session('2026-12-12', 'Révisé les katakana.');

      const types = await store.allTypes();
      expect(types.map((type) => type.name)).toEqual(
        expect.arrayContaining(['Morceau', 'Compétence', 'Séance']),
      );
      expect(types.find((type) => type.name === 'Séance')?.system_kind).toBe('session');
      expect(types.find((type) => type.name === 'Morceau')?.system_kind).toBeNull();

      const hits = await store.searchAll('katakana', {
        spaceId: ids.japonais,
        typeId: null,
        limit: 10,
      });
      expect(hits.map((hit) => hit.entry_id)).toEqual(
        expect.arrayContaining([katakana, older, newer]),
      );
      expect(hits.every((hit) => hit.file_id === null)).toBe(true);
      expect(
        await store.searchAll('katakana', { spaceId: ids.guitare, typeId: null, limit: 10 }),
      ).toEqual([]);

      const sessions = await store.listSessions({
        spaceId: ids.japonais,
        from: null,
        to: null,
        limit: 10,
      });
      expect(sessions.map((row) => row.id)).toEqual([newer, older]);
      expect(sessions[0]).toMatchObject({
        title: 'Séance du 2026-12-12',
        fields: { date: '2026-12-12', difficulties: 'ツ et シ' },
        content_text: 'Révisé les katakana.',
        space_ids: [ids.japonais],
      });
      const december = await store.listSessions({
        spaceId: null,
        from: '2026-12-05',
        to: '2026-12-31',
        limit: 10,
      });
      expect(december.map((row) => row.id)).toEqual([newer]);

      // The days of a month, with the start of the texts on demand (step 14).
      noError(
        await client.from('day_notes').insert({ day: '2026-12-12', rating: 4, note: 'Bien lu.' }),
      );
      const days = await store.readDays('2026-12-05', '2026-12-31', { texts: true });
      expect(days.sessions).toEqual([
        expect.objectContaining({
          id: newer,
          day: '2026-12-12',
          space_ids: [ids.japonais],
          text: 'Révisé les katakana.',
        }),
      ]);
      expect(days.notes).toEqual([{ day: '2026-12-12', rating: 4, note: 'Bien lu.' }]);
      const bare = await store.readDays('2026-12-01', '2026-12-31', { texts: false });
      expect(bare.sessions.map((row) => [row.id, row.text])).toEqual(
        expect.arrayContaining([
          [older, ''],
          [newer, ''],
        ]),
      );

      const tree = await store.skillTree(ids.japonais);
      expect(tree.skills.map((row) => [row.title, row.level])).toEqual([
        ['Hiragana', 3],
        ['Katakana', 1],
      ]);
      // Each with its id: a path from a source adds resources to it (step 4, added lot).
      const items = tree.skills[1]?.items ?? [];
      expect(items.map(({ label, done }) => ({ label, done }))).toEqual([
        { label: 'ア行', done: true },
        { label: 'règles de katakanisation', done: false },
      ]);
      expect(items.every((item) => typeof item.id === 'string')).toBe(true);
      expect(tree.links).toEqual([{ from_id: hiragana, to_id: katakana, kind: 'prerequisite_of' }]);
      expect((await store.skillTree(ids.guitare)).skills).toEqual([]);

      // The goals, in a space or in none, and the skill that serves one of them (step 15).
      const [menu] = ok(
        await client.rpc('create_goals', {
          p_titles: ['Lire un menu', 'Lire un manga'],
          p_year: 2027,
          p_space_id: ids.japonais,
        }),
      );
      const [licence] = ok(await client.rpc('create_goals', { p_titles: ['Passer le permis'] }));
      if (!menu || !licence) throw new Error('No goal');
      noError(
        await client.rpc('link_entries', { p_from: menu, p_to: katakana, p_kind: 'related_to' }),
      );
      const goal = { status: 'open', year: 2027, target_date: null };
      const inJapanese = [
        { ...goal, id: menu, title: 'Lire un menu', space_ids: [ids.japonais] },
        expect.objectContaining({ ...goal, title: 'Lire un manga' }) as unknown,
      ];
      expect(await store.listGoals(ids.japonais)).toEqual(inJapanese);
      expect(await store.listGoals(null)).toEqual([
        ...inJapanese,
        { ...goal, id: licence, title: 'Passer le permis', year: null, space_ids: [] },
      ]);
      expect(await store.listGoals(ids.guitare)).toEqual([]);
      expect((await store.skillTree(ids.japonais)).links).toContainEqual({
        from_id: menu,
        to_id: katakana,
        kind: 'related_to',
      });
    } finally {
      await account.cleanup();
    }
  });

  it('lets Claude tell a session, propose and apply changes (step 4 lot 2)', async () => {
    const account = await newAccount();
    try {
      const ids = await seed(account.client);
      const { client, store } = account;
      const skillType = ok(
        await client.from('entry_types').select('id').eq('system_kind', 'skill').single(),
      ).id;
      const chords = ok(
        await client.rpc('create_entry', {
          p_type_id: skillType,
          p_space_ids: [ids.guitare],
          p_title: 'Changements d’accords',
          p_fields: { level: 1 },
        }),
      );
      const item = ok(
        await client
          .from('skill_items')
          .insert({ skill_id: chords, label: 'Em7 → G', position: 0 })
          .select('id')
          .single(),
      ).id;
      const mcp = createMcpServer({
        store,
        appUrl: 'https://app.example',
        now: () => new Date('2026-12-13T12:00:00Z'),
        newId: () => crypto.randomUUID(),
        repos: { fetchFile: () => Promise.resolve({ status: 'not_found' as const }) },
      });
      const call = async (name: string, args: Record<string, unknown>) => {
        const result = await mcp.call(name, args);
        if (result.isError) throw new Error(result.content[0]?.text);
        return result.structuredContent ?? {};
      };

      const told = await call('log_session', {
        space: 'Guitare',
        text: 'J’ai appris Hotel California et fini Wonderwall.',
        duration_min: 40,
      });
      const sessionId = told.session_id as string;
      const session = ok(
        await client.from('entries').select('fields, content_text').eq('id', sessionId).single(),
      );
      expect(session).toMatchObject({
        fields: { date: '2026-12-13', duration_min: 40 },
        content_text: 'J’ai appris Hotel California et fini Wonderwall.',
      });
      const capture = ok(
        await client
          .from('captures')
          .select('id, origin, status')
          .eq('session_entry_id', sessionId)
          .single(),
      );
      expect(capture).toMatchObject({ origin: 'mcp', status: 'done' });

      const proposed = await call('propose_changes', {
        session_id: sessionId,
        operations: [
          { op: 'create_entry', type_id: ids.morceau, title: 'Hotel California' },
          { op: 'update_entry', entry_id: ids.wonderwall, fields: { statut: 'Appris' } },
          { op: 'link', from_id: sessionId, to_id: 'new:1', kind: 'mentions' },
          { op: 'add_evidence', skill_id: chords },
          { op: 'check_item', item_id: item },
        ],
      });
      const proposalIds = (proposed.proposals as Array<{ id: string }>).map((one) => one.id);
      expect(proposalIds).toHaveLength(5);
      expect(
        ok(await client.from('captures').select('status').eq('id', capture.id).single()).status,
      ).toBe('proposed');
      expect(
        ok(await client.from('entries').select('fields').eq('id', ids.wonderwall).single()).fields,
      ).toEqual({ statut: 'en_cours' });

      // The user agreed to all but the evidence.
      const accepted = proposalIds.filter((_, index) => index !== 3);
      const applied = await call('apply_proposals', { proposal_ids: accepted });
      expect(applied.results).toHaveLength(4);
      const created = (applied.results as Array<{ op: string; entry_id?: string }>).find(
        (one) => one.op === 'create_entry',
      )?.entry_id;
      expect(created).toBeDefined();
      expect(
        ok(await client.from('entries').select('fields').eq('id', ids.wonderwall).single()).fields,
      ).toEqual({ statut: 'appris' });
      const versions = ok(
        await client.from('entry_versions').select('actor').eq('entry_id', ids.wonderwall),
      );
      expect(versions.map((version) => version.actor)).toEqual(['ai_mcp']);
      expect(
        ok(
          await client
            .from('relations')
            .select('to_id')
            .eq('from_id', sessionId)
            .eq('kind', 'mentions'),
        ),
      ).toEqual([{ to_id: created }]);
      expect(ok(await client.from('skill_items').select('done').eq('id', item).single()).done).toBe(
        true,
      );
      // The evidence still waits: the capture is not filed yet.
      expect(
        ok(await client.from('captures').select('status').eq('id', capture.id).single()).status,
      ).toBe('proposed');

      const again = await mcp.call('apply_proposals', { proposal_ids: accepted });
      expect(again.isError).toBe(true);
      await expect(store.applyMcpProposals([proposalIds[3] ?? ''])).resolves.toHaveLength(1);
      expect(
        ok(await client.from('captures').select('status').eq('id', capture.id).single()).status,
      ).toBe('done');
    } finally {
      await account.cleanup();
    }
  });

  it('lets Claude fill an entry from the web, with the pages, outside a session (step 6 lot 8)', async () => {
    const account = await newAccount();
    try {
      const { client, store } = account;
      const space = ok(
        await client.from('spaces').insert({ name: 'Jeux', position: 1 }).select('id').single(),
      ).id;
      const game = ok(
        await client
          .from('entry_types')
          .insert({
            name: 'Jeu',
            fields: [
              { key: 'avancement', label: 'Avancement', kind: 'text' },
              {
                key: 'duree_moyenne',
                label: 'Durée moyenne',
                kind: 'duration',
                web_fillable: true,
              },
              { key: 'prix', label: 'Prix', kind: 'number', unit: '€', web_fillable: true },
            ],
          })
          .select('id')
          .single(),
      ).id;
      const entry = ok(
        await client.rpc('create_entry', {
          p_type_id: game,
          p_space_ids: [space],
          p_title: 'Pokémon Pokopia',
          p_fields: { avancement: 'En cours' },
        }),
      );
      const mcp = createMcpServer({
        store,
        appUrl: 'https://app.example',
        now: () => new Date('2026-12-24T12:00:00Z'),
        newId: () => crypto.randomUUID(),
        repos: { fetchFile: () => Promise.resolve({ status: 'not_found' as const }) },
      });
      const call = async (name: string, args: Record<string, unknown>) => {
        const result = await mcp.call(name, args);
        if (result.isError) throw new Error(result.content[0]?.text);
        return result.structuredContent ?? {};
      };

      const proposed = await call('propose_changes', {
        operations: [
          {
            op: 'update_entry',
            entry_id: entry,
            fields: { duree_moyenne: '40 h', prix: '69,99' },
            sources: {
              duree_moyenne: 'https://vandal.elespanol.com/juegos/switch2/pokopia',
              prix: 'https://www.nintendolife.com/games/switch-2/pokemon_pokopia',
            },
          },
        ],
      });
      const ids = (proposed.proposals as Array<{ id: string }>).map((one) => one.id);
      await call('apply_proposals', { proposal_ids: ids });
      expect(
        ok(await client.from('entries').select('fields').eq('id', entry).single()).fields,
      ).toEqual({
        avancement: 'En cours',
        duree_moyenne: 2400,
        prix: 69.99,
        _sources: {
          duree_moyenne: {
            url: 'https://vandal.elespanol.com/juegos/switch2/pokopia',
            date: '2026-12-24',
          },
          prix: {
            url: 'https://www.nintendolife.com/games/switch-2/pokemon_pokopia',
            date: '2026-12-24',
          },
        },
      });
    } finally {
      await account.cleanup();
    }
  });

  it('reads the transcripts of an entry, every segment, and finds their moments (step 4 lot 4)', async () => {
    const account = await newAccount();
    try {
      const ids = await seed(account.client);
      const { client, store } = account;
      const transcript = ok(
        await client
          .from('transcripts')
          .insert({
            entry_id: ids.wonderwall,
            name: 'cours.mp4',
            source_kind: 'mp4',
            duration_s: 3600,
          })
          .select('id')
          .single(),
      ).id;
      // More segments than the API gives at once.
      const segments = Array.from({ length: 1201 }, (_, i) => ({
        start_s: i * 3,
        end_s: i * 3 + 2,
        text: i === 1000 ? 'Les katakana servent aux mots étrangers.' : `Phrase ${i + 1}.`,
      }));
      ok(
        await client.rpc('save_transcript_part', {
          p_transcript_id: transcript,
          p_from_s: 0,
          p_segments: segments,
          p_done_s: 3600,
          p_last: true,
          p_language: 'fr',
        }),
      );

      expect(await store.entryTranscripts(ids.wonderwall)).toEqual([
        {
          id: transcript,
          entry_id: ids.wonderwall,
          name: 'cours.mp4',
          duration_s: 3600,
          status: 'done',
          done_s: 3600,
          language: 'fr',
        },
      ]);
      expect((await store.getTranscript(transcript))?.name).toBe('cours.mp4');
      const read = await store.transcriptSegments(transcript, 5000);
      expect(read).toHaveLength(1201);
      expect(read[1000]).toEqual({ start_s: 3000, end_s: 3002, text: segments[1000]?.text });
      expect(await store.transcriptSegments(transcript, 10)).toHaveLength(10);

      const found = await store.searchAll('étrangers', { spaceId: null, typeId: null, limit: 10 });
      expect(found.map((hit) => [hit.file_name, hit.transcript_id, hit.start_s])).toEqual([
        ['cours.mp4', transcript, 3000],
      ]);
    } finally {
      await account.cleanup();
    }
  });

  it('reads the pages of a file of an entry, from page to page (step 5 lot 4)', async () => {
    const account = await newAccount();
    try {
      const ids = await seed(account.client);
      const { client, store } = account;
      const owner = (await client.auth.getUser()).data.user?.id ?? '';
      const file = crypto.randomUUID();
      noError(
        await client.from('files').insert({
          id: file,
          entry_id: ids.wonderwall,
          bucket: 'files',
          path: `${owner}/${file}`,
          name: 'fiche-3.pdf',
          mime: 'application/pdf',
          size_bytes: 4,
          kind: 'pdf',
        }),
      );
      // Not read yet: nothing to take.
      expect(
        await store.entryFilePages(ids.wonderwall, file, { from: null, to: null, limit: 40 }),
      ).toBeNull();
      noError(
        await client.rpc('save_file_pages', {
          p_file_id: file,
          p_start: 1,
          p_pages: ['Exercice 1', '', 'Exercice 2', 'Corrigé'],
          p_last: true,
        }),
      );
      const all = await store.entryFilePages(ids.wonderwall, file, {
        from: null,
        to: null,
        limit: 40,
      });
      expect(all?.name).toBe('fiche-3.pdf');
      // A page without text is left out.
      expect(all?.pages.map((page) => page.page)).toEqual([1, 3, 4]);
      const some = await store.entryFilePages(ids.wonderwall, file, { from: 2, to: 3, limit: 40 });
      expect(some?.pages).toEqual([{ file_id: file, page: 3, text: 'Exercice 2' }]);
      expect(
        (await store.entryFilePages(ids.wonderwall, file, { from: null, to: null, limit: 1 }))
          ?.pages,
      ).toHaveLength(1);
      // The file of another entry.
      expect(
        await store.entryFilePages(crypto.randomUUID(), file, { from: null, to: null, limit: 40 }),
      ).toBeNull();
    } finally {
      await account.cleanup();
    }
  });

  it('reads the rows and the old storage of the files as the user (R2 lot)', async () => {
    const owner = await newAccount();
    const other = await newAccount();
    try {
      const ids = await seed(owner.client);
      const ownerId = (await owner.client.auth.getUser()).data.user?.id ?? '';
      const token = async (account: Account) =>
        (await account.client.auth.getSession()).data.session?.access_token ?? '';
      const rows = createFileRows(config, await token(owner));
      const others = createFileRows(config, await token(other));
      const file = crypto.randomUUID();
      const path = `${ownerId}/${file}`;
      noError(
        await owner.client.from('files').insert({
          id: file,
          entry_id: ids.wonderwall,
          bucket: 'files',
          path,
          name: 'Tab.pdf',
          mime: 'application/pdf',
          size_bytes: 11,
          kind: 'pdf',
        }),
      );
      noError(
        await owner.client.storage
          .from('files')
          .upload(path, new Blob(['%PDF-1.7 ok'], { type: 'application/pdf' })),
      );

      expect(await rows.find(file)).toEqual({ id: file, mime: 'application/pdf' });
      expect(await rows.legacyList(ownerId, 5)).toEqual([file]);
      const read = await rows.legacyRead(path);
      expect(await read?.text()).toBe('%PDF-1.7 ok');
      expect(read?.type).toMatch(/^application\/pdf/);
      expect(await rows.legacyRead(`${ownerId}/${crypto.randomUUID()}`)).toBeNull();

      // Another account finds nothing of it.
      expect(await others.find(file)).toBeNull();
      expect(await others.legacyList(ownerId, 5)).toEqual([]);
      expect(await others.legacyRead(path)).toBeNull();
      await others.legacyRemove([path]);
      expect(await rows.legacyList(ownerId, 5)).toEqual([file]);

      // The file goes: its content waits to be deleted, then is forgotten.
      noError(await owner.client.from('files').delete().eq('id', file));
      const queued = await rows.queued(10);
      expect(queued.map((row) => row.path)).toEqual([path]);
      expect(await others.queued(10)).toEqual([]);
      await rows.legacyRemove([path]);
      expect(await rows.legacyList(ownerId, 5)).toEqual([]);
      await rows.dequeue(queued.map((row) => row.id));
      expect(await rows.queued(10)).toEqual([]);
    } finally {
      await owner.cleanup();
      await other.cleanup();
    }
  });

  it('reads the photos joined to a capture, and names its other files (step 12)', async () => {
    const owner = await newAccount();
    const other = await newAccount();
    try {
      const ownerId = (await owner.client.auth.getUser()).data.user?.id ?? '';
      const file = (name: string, mime: string, kind: string) => ({
        id: crypto.randomUUID(),
        name,
        mime,
        size_bytes: 4,
        kind,
      });
      const photo = file('Cahier.jpg', 'image/jpeg', 'image');
      const notes = file('Notes.pdf', 'application/pdf', 'pdf');
      const waiting = file('Pas arrivée.jpg', 'image/jpeg', 'image');
      const capture = ok(
        await owner.client.rpc('create_capture', {
          p_id: crypto.randomUUID(),
          p_text: '',
          p_files: [photo, notes, waiting],
        }),
      ).id;
      // The contents of the photo and the PDF arrived; not the last one.
      noError(
        await owner.client.from('files').update({ extract_status: 'skipped' }).eq('id', photo.id),
      );
      noError(
        await owner.client.from('files').update({ extract_status: 'pending' }).eq('id', notes.id),
      );
      const stored = new Map([[`${ownerId}/${photo.id}`, new TextEncoder().encode('jpeg')]]);
      const bucket = {
        get: (key: string) => {
          const bytes = stored.get(key);
          return Promise.resolve(
            bytes
              ? { size: bytes.byteLength, arrayBuffer: () => Promise.resolve(bytes.buffer) }
              : null,
          );
        },
      } as unknown as R2Bucket;
      const token = async (account: Account) =>
        (await account.client.auth.getSession()).data.session?.access_token ?? '';

      const read = await createSupabaseStore(config, await token(owner), bucket).captureAttachments(
        capture,
        5,
      );
      expect(read.photos.map((image) => image.mimeType)).toEqual(['image/jpeg']);
      expect(new TextDecoder().decode(read.photos[0]?.data)).toBe('jpeg');
      expect(read.others).toEqual(['Notes.pdf']);
      // No photo read past the limit: it is named.
      expect(
        await createSupabaseStore(config, await token(owner), bucket).captureAttachments(
          capture,
          0,
        ),
      ).toEqual({ photos: [], others: ['Cahier.jpg', 'Notes.pdf'] });
      // Another account finds nothing of it.
      expect(
        await createSupabaseStore(config, await token(other), bucket).captureAttachments(
          capture,
          5,
        ),
      ).toEqual({ photos: [], others: [] });
    } finally {
      await owner.cleanup();
      await other.cleanup();
    }
  });

  it('keeps each account to its own data', async () => {
    const owner = await newAccount();
    const other = await newAccount();
    try {
      const ids = await seed(owner.client);
      expect(await other.store.getCapture(ids.capture)).toBeNull();
      expect(await other.store.listSpaces()).toEqual([]);
      expect(await other.store.listTypes()).toEqual([]);
      expect((await other.store.allTypes()).map((type) => type.id)).not.toContain(ids.morceau);
      expect(
        await other.store.searchAll('Wonderwall', { spaceId: null, typeId: null, limit: 5 }),
      ).toEqual([]);
      expect(
        await other.store.listSessions({ spaceId: null, from: null, to: null, limit: 5 }),
      ).toEqual([]);
      noError(
        await owner.client
          .from('day_notes')
          .insert({ day: '2026-12-13', rating: 5, note: 'Enfin !' }),
      );
      expect(await other.store.readDays('2026-01-01', '2026-12-31', { texts: true })).toEqual(
        emptyDays(),
      );
      expect(await other.store.skillTree(null)).toEqual({ skills: [], links: [] });
      ok(await owner.client.rpc('create_goals', { p_titles: ['Passer le permis'] }));
      expect(await other.store.listGoals(null)).toEqual([]);
      expect(await other.store.searchEntries('Wonderwall', { limit: 5, any: false })).toEqual([]);
      expect(await other.store.entrySpaces([ids.wonderwall])).toEqual(new Map());
      expect(await other.store.getEntry(ids.wonderwall)).toBeNull();
      expect(await other.store.entryLinks(ids.wonderwall)).toEqual([]);
      expect(await other.store.getProfile()).toBe('');
      const refused = await other.store
        .fileWithAi({
          captureId: ids.capture,
          rawText: A1_TEXT,
          session: {
            space_id: ids.guitare,
            date: '2026-12-13',
            duration_min: null,
            content: null,
            content_text: '',
          },
          proposals: [],
        })
        .catch((error: unknown) => error);
      expect((refused as StoreError).code).toBe('not_found');
    } finally {
      await owner.cleanup();
      await other.cleanup();
    }
  });

  it('keeps the GitHub account of each user, the new token in place of the old (step 10)', async () => {
    const owner = await newAccount();
    const other = await newAccount();
    try {
      expect(await owner.store.getGithubAccount()).toBeNull();
      await owner.store.saveGithubAccount({
        login: 'damien',
        token_cipher: 'v1:first:sealed',
        expires_at: '2027-12-28T10:00:00.000Z',
      });
      await owner.store.saveGithubAccount({
        login: 'damien',
        token_cipher: 'v1:second:sealed',
        expires_at: null,
      });
      expect(await owner.store.getGithubAccount()).toEqual({
        login: 'damien',
        token_cipher: 'v1:second:sealed',
        expires_at: null,
      });
      expect(await other.store.getGithubAccount()).toBeNull();
      const rows = ok(await owner.client.from('github_accounts').select('login, updated_at'));
      expect(rows).toHaveLength(1);
    } finally {
      await owner.cleanup();
      await other.cleanup();
    }
  });

  it('keeps the meaning prints of the entries and finds the closest (step 11)', async () => {
    const owner = await newAccount();
    const other = await newAccount();
    try {
      const { client, store } = owner;
      const notion = ok(
        await client.from('entry_types').insert({ name: 'Notion' }).select('id').single(),
      ).id;
      const inserted = ok(
        await client
          .from('entries')
          .insert([
            { type_id: notion, title: 'Spring Arm', content_text: 'La caméra suit le joueur.' },
            { type_id: notion, title: 'Accords', content_text: 'Do, ré, mi.' },
          ])
          .select('id, title'),
      );
      const arm = inserted.find((entry) => entry.title === 'Spring Arm')?.id ?? '';
      const chords = inserted.find((entry) => entry.title === 'Accords')?.id ?? '';
      const print = (axis: number) =>
        Array.from({ length: 768 }, (_, index) => (index === axis ? 1 : 0));

      const stale = await store.entriesToEmbed('gemini-embedding-2', 16);
      expect(stale.map((entry) => entry.title).sort()).toEqual(['Accords', 'Spring Arm']);
      expect(stale.find((entry) => entry.entry_id === arm)?.body).toBe(
        'Notion\nLa caméra suit le joueur.',
      );
      await store.saveEmbeddings(
        'gemini-embedding-2',
        stale.map((entry) => ({
          entry_id: entry.entry_id,
          text_hash: entry.text_hash,
          vector: print(entry.entry_id === arm ? 0 : 1),
        })),
      );
      expect(await store.entriesToEmbed('gemini-embedding-2', 16)).toEqual([]);

      const close = await store.searchMeaning(print(0), 'gemini-embedding-2', {
        spaceId: null,
        typeId: null,
        limit: 5,
      });
      expect(close.map((hit) => [hit.entry_id, Math.round(hit.similarity * 100) / 100])).toEqual([
        [arm, 1],
        [chords, 0],
      ]);
      expect(close[0]).toMatchObject({ title: 'Spring Arm', excerpt: 'La caméra suit le joueur.' });

      // A new print replaces the one before; another account finds nothing.
      await store.saveEmbeddings('gemini-embedding-2', [
        { entry_id: chords, text_hash: 'b'.repeat(32), vector: print(0) },
      ]);
      expect(ok(await client.from('entry_embeddings').select('entry_id'))).toHaveLength(2);
      expect(
        await other.store.searchMeaning(print(0), 'gemini-embedding-2', {
          spaceId: null,
          typeId: null,
          limit: 5,
        }),
      ).toEqual([]);
    } finally {
      await owner.cleanup();
      await other.cleanup();
    }
  });

  it('gives each repo of the base with the entries that hold a link to it', async () => {
    const owner = await newAccount();
    try {
      const { client, store } = owner;
      const projet = ok(
        await client.from('entry_types').insert({ name: 'Projet' }).select('id').single(),
      ).id;
      const inserted = ok(
        await client
          .from('entries')
          .insert([
            {
              type_id: projet,
              title: 'Jeu de tanks',
              fields: { github: 'https://github.com/DamienLecoq/tank-game/' },
            },
            {
              type_id: projet,
              title: 'Ancien',
              fields: { repo: 'github.com/damienlecoq/tank-game.git' },
            },
          ])
          .select('id, title'),
      );
      const tank = inserted.find((entry) => entry.title === 'Jeu de tanks');
      const old = inserted.find((entry) => entry.title === 'Ancien');
      noError(
        await client
          .from('entries')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', old?.id ?? ''),
      );
      noError(
        await client.from('link_previews').insert({
          kind: 'github_repo',
          ref: 'damienlecoq/tank-game',
          data: {
            status: 'ok',
            full_name: 'DamienLecoq/tank-game',
            description: null,
            stars: 0,
            languages: [],
            topics: [],
            pushed_at: '2026-08-31T10:00:00Z',
            archived: false,
            private: true,
            readme: null,
            tree: ['Source/'],
            tree_truncated: false,
          },
        }),
      );
      expect(await store.listRepos()).toEqual([
        expect.objectContaining({
          ref: 'damienlecoq/tank-game',
          full_name: 'DamienLecoq/tank-game',
          private: true,
          entries: [{ id: tank?.id, title: 'Jeu de tanks' }],
        }),
      ]);
    } finally {
      await owner.cleanup();
    }
  });
});
