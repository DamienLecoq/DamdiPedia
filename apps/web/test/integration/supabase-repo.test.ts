// @vitest-environment node
import { entryAiResponseSchema, type Database, type Json } from '@damdipedia/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { FileApi } from '../../src/data/file-api';
import { RepoError } from '../../src/data/repo';
import { createSupabaseRepo } from '../../src/data/supabase-repo';
import { codeOf, repoContract, type TestAccount } from '../repo-contract';

// Given by `npm run test:integration` from the local Supabase (`npx supabase start`). Without
// them, these tests are skipped.
function setting(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
const url = setting(import.meta.env.SUPABASE_TEST_URL);
const publishableKey = setting(import.meta.env.SUPABASE_TEST_PUBLISHABLE_KEY);
const secretKey = setting(import.meta.env.SUPABASE_TEST_SECRET_KEY);
const configured = url !== '' && publishableKey !== '' && secretKey !== '';

const options = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};

/**
 * The stored files as the `api` Worker keeps them (its routes have their own tests), in memory: the
 * rows of the files and the contents to delete are the base's own.
 */
function workerFiles(client: SupabaseClient<Database>): FileApi {
  const stored = new Map<string, Blob>();
  const folder = async () => (await client.auth.getUser()).data.user?.id ?? '';
  return {
    async put(id, content) {
      const row = await client.from('files').select('id').eq('id', id).maybeSingle();
      if (!row.data) throw new RepoError('not_found');
      const key = `${await folder()}/${id}`;
      if (stored.has(key)) return 'exists';
      stored.set(key, content);
      return 'stored';
    },
    async read(id) {
      const content = stored.get(`${await folder()}/${id}`);
      if (!content) throw new RepoError('not_found');
      return content;
    },
    async urls(files) {
      const owner = await folder();
      return Object.fromEntries(
        files.map((file) => [file.id, `https://api.test/files/signed?key=${owner}/${file.id}`]),
      );
    },
    async cleanUp() {
      const rows = await client.from('storage_cleanup').select('id, path').limit(100);
      if (rows.error) throw new Error(rows.error.message);
      for (const row of rows.data) stored.delete(row.path);
      if (rows.data.length > 0) {
        const deleted = await client
          .from('storage_cleanup')
          .delete()
          .in(
            'id',
            rows.data.map((row) => row.id),
          );
        if (deleted.error) throw new Error(deleted.error.message);
      }
      return rows.data.length;
    },
    move: () => Promise.resolve({ moved: 0, left: false }),
  };
}

/** A new account, signed in like the app; deleting it removes all its data. */
async function newAccount(): Promise<TestAccount> {
  const admin = createClient<Database>(url, secretKey, options);
  const email = `repo-${crypto.randomUUID()}@example.test`;
  const password = crypto.randomUUID();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const userId = created.data.user.id;

  const client = createClient<Database>(url, publishableKey, options);
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;

  return {
    repo: createSupabaseRepo(client, workerFiles(client)),
    // As the `api` Worker does, with the user's rights.
    fileWithAi: async ({ captureId, rawText, session, proposals }) => {
      const filed = await client.rpc('file_capture_with_ai', {
        p_capture_id: captureId,
        p_raw_text: rawText,
        p_session: session as unknown as Json,
        p_proposals: proposals as unknown as Json,
      });
      if (filed.error) throw new Error(filed.error.message);
      return filed.data;
    },
    storeEntryProposals: async ({ entryId, kind, proposals }) => {
      const stored = await client.rpc('store_entry_proposals', {
        p_entry_id: entryId,
        p_kind: kind,
        p_proposals: proposals as unknown as Json,
      });
      if (stored.error) throw new Error(stored.error.message);
      return entryAiResponseSchema.parse(stored.data);
    },
    keepGithubAccount: async ({ login, expires_at }) => {
      const kept = await client
        .from('github_accounts')
        .upsert({ login, expires_at, token_cipher: 'v1:test:sealed' }, { onConflict: 'owner_id' });
      if (kept.error) throw new Error(kept.error.message);
    },
    cleanup: async () => {
      const deleted = await admin.auth.admin.deleteUser(userId);
      if (deleted.error) throw deleted.error;
    },
  };
}

describe.skipIf(!configured)('supabase repo', () => {
  repoContract(newAccount);
});

describe.skipIf(!configured)('supabase repo, two accounts', () => {
  it('keeps each account to its own data', async () => {
    const owner = await newAccount();
    const other = await newAccount();
    try {
      const space = await owner.repo.createSpace({
        name: 'Guitare',
        color: null,
        description: null,
      });
      const type = await owner.repo.createType({ name: 'Morceau', icon: null, fields: [] });
      const id = await owner.repo.createEntry({ typeId: type.id, spaceIds: [space.id] });
      const { repo } = other;

      expect(await repo.listSpaces()).toEqual([]);
      expect((await repo.listTypes()).some((item) => item.id === type.id)).toBe(false);
      expect(await repo.listSpaceEntries(space.id)).toEqual([]);
      expect(await repo.getEntry(id)).toBeNull();

      expect(await codeOf(repo.updateSpace(space.id, { name: 'Japonais' }))).toBe('not_found');
      expect(await codeOf(repo.deleteSpace(space.id))).toBe('not_found');
      expect(await codeOf(repo.updateType(type.id, { name: 'Jeu' }))).toBe('not_found');
      expect(await codeOf(repo.deleteType(type.id))).toBe('not_found');
      expect(await codeOf(repo.updateEntry(id, { title: 'Pris' }))).toBe('not_found');
      expect(await codeOf(repo.setEntrySpaces(id, [space.id]))).toBe('not_found');
      expect(await codeOf(repo.trashEntry(id))).toBe('not_found');
      expect(await codeOf(repo.createEntry({ typeId: type.id, spaceIds: [space.id] }))).toBe(
        'invalid',
      );
      // Proposing types in another account's space changes nothing there, whatever it answers.
      await codeOf(repo.setSpaceTypes(space.id, []));
      await codeOf(repo.setSpaceTypes(space.id, [type.id]));
      expect(await repo.listTypeSpaces()).toEqual([]);

      const capture = await owner.repo.createCapture('Séance de 45 min.');
      expect(await repo.listPendingCaptures()).toEqual([]);
      expect(await repo.listSessions()).toEqual([]);
      expect(await codeOf(repo.updateCaptureText(capture.id, 'Pris'))).toBe('not_found');
      expect(await codeOf(repo.discardCapture(capture.id))).toBe('not_found');
      expect(
        await codeOf(
          repo.fileCaptureAsSession(capture.id, { spaceId: space.id, date: '2026-12-13' }),
        ),
      ).toBe('not_found');
      const own = await repo.createCapture('Kana');
      expect(
        await codeOf(repo.fileCaptureAsSession(own.id, { spaceId: space.id, date: '2026-12-13' })),
      ).toBe('invalid');
      expect(await owner.repo.listPendingCaptures()).toMatchObject([
        { id: capture.id, raw_text: 'Séance de 45 min.', status: 'new' },
      ]);

      // The export of the other account holds its own rows only.
      const exported = await repo.exportTables();
      expect(exported.spaces).toEqual([]);
      expect(exported.entries).toEqual([]);
      expect(exported.captures.map((row) => row.id)).toEqual([own.id]);
      expect(exported.profiles).toHaveLength(1);
      const owners = Object.values(exported)
        .flat()
        .map((row) => row.owner_id ?? row.id);
      expect(new Set(owners).size).toBe(1);

      expect(await owner.repo.getEntry(id)).toMatchObject({ title: '', space_ids: [space.id] });
      expect(await owner.repo.listTypeSpaces()).toEqual([{ type_id: type.id, space_id: space.id }]);
    } finally {
      await owner.cleanup?.();
      await other.cleanup?.();
    }
  });
});

describe.skipIf(!configured)('supabase repo, importing a backup', () => {
  it('takes back only the backup of the same account, and touches no other', async () => {
    const owner = await newAccount();
    const other = await newAccount();
    try {
      const space = await owner.repo.createSpace({
        name: 'Guitare',
        color: null,
        description: null,
      });
      const type = await owner.repo.createType({ name: 'Morceau', icon: null, fields: [] });
      const id = await owner.repo.createEntry({
        typeId: type.id,
        spaceIds: [space.id],
        title: 'Wonderwall',
      });
      const backup = await owner.repo.exportTables();

      // Another account cannot import it, in either mode, and nothing is written.
      expect(await codeOf(other.repo.importBackup('add', backup))).toBe('other_account');
      expect(await codeOf(other.repo.importBackup('replace', backup))).toBe('other_account');
      expect(await other.repo.listSpaces()).toEqual([]);

      // A backup of the other account, replaced into it, leaves the owner's rows alone.
      await other.repo.createSpace({ name: 'Japonais', color: null, description: null });
      const theirs = await other.repo.exportTables();
      await other.repo.importBackup('replace', theirs);
      expect((await other.repo.listSpaces()).map((row) => row.name)).toEqual(['Japonais']);
      expect((await owner.repo.getEntry(id))?.title).toBe('Wonderwall');

      // A row of another account slipped into a backup stops the whole import.
      const mixed = await owner.repo.exportTables();
      mixed.spaces.push({ ...theirs.spaces[0] });
      expect(await codeOf(owner.repo.importBackup('replace', mixed))).toBe('other_account');
      expect((await owner.repo.getEntry(id))?.title).toBe('Wonderwall');
    } finally {
      await owner.cleanup?.();
      await other.cleanup?.();
    }
  });
});
