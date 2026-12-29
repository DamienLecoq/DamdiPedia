import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Database } from '@damdipedia/shared';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminClient, restoreFiles, runBackup, type FileStore } from '../../src/backup-lib';

// Given by `npm run test:integration` from the local Supabase. Without them, skipped.
const url = process.env.SUPABASE_TEST_URL ?? '';
const publishableKey = process.env.SUPABASE_TEST_PUBLISHABLE_KEY ?? '';
const secretKey = process.env.SUPABASE_TEST_SECRET_KEY ?? '';
const configured = url !== '' && publishableKey !== '' && secretKey !== '';

const options = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};

/** Stands in for R2: its objects by key, and how many times it was checked. */
function memoryStore() {
  const objects = new Map<string, { text: string; type?: string }>();
  let checks = 0;
  const store: FileStore = {
    check: () => {
      checks += 1;
      return Promise.resolve();
    },
    read: (key) => {
      const found = objects.get(key);
      return Promise.resolve(found ? new TextEncoder().encode(found.text) : null);
    },
    write: (key, content, type) => {
      objects.set(key, { text: new TextDecoder().decode(content), type });
      return Promise.resolve();
    },
  };
  return { store, objects, checks: () => checks };
}

describe.skipIf(!configured)('daily backup', () => {
  const email = `backup-${crypto.randomUUID()}@example.test`;
  let userId = '';
  let fileId = '';
  let out = '';

  beforeAll(async () => {
    const admin = adminClient(url, secretKey);
    const password = crypto.randomUUID();
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) throw created.error;
    userId = created.data.user.id;

    // The account fills itself, as the app does, with its own rights.
    const client = createClient<Database>(url, publishableKey, options);
    const signedIn = await client.auth.signInWithPassword({ email, password });
    if (signedIn.error) throw signedIn.error;
    const space = await client.from('spaces').insert({ name: 'Guitare' }).select('id').single();
    const type = await client
      .from('entry_types')
      .insert({ name: 'Morceau', fields: [{ key: 'capo', label: 'Capo', kind: 'number' }] })
      .select('id')
      .single();
    if (space.error) throw new Error(space.error.message);
    if (type.error) throw new Error(type.error.message);
    const entry = await client.rpc('create_entry', {
      p_type_id: type.data.id,
      p_space_ids: [space.data.id],
      p_title: 'Wonderwall',
    });
    if (entry.error) throw entry.error;
    await client
      .from('entries')
      .update({ fields: { capo: 2 } })
      .eq('id', entry.data);
    fileId = crypto.randomUUID();
    const file = await client.from('files').insert({
      id: fileId,
      entry_id: entry.data,
      bucket: 'files',
      path: `${userId}/${fileId}`,
      name: 'Tab.pdf',
      kind: 'pdf',
      mime: 'application/pdf',
      size_bytes: 12,
    });
    if (file.error) throw file.error;
    const upload = await client.storage
      .from('files')
      .upload(`${userId}/${fileId}`, new Blob(['%PDF-1.7 tab'], { type: 'application/pdf' }), {
        contentType: 'application/pdf',
      });
    if (upload.error) throw upload.error;
    await client.from('files').update({ extract_status: 'pending' }).eq('id', fileId);

    out = await mkdtemp(join(tmpdir(), 'damdipedia-backup-'));
  });

  afterAll(async () => {
    if (userId) await adminClient(url, secretKey).auth.admin.deleteUser(userId);
    if (out) await rm(out, { recursive: true, force: true });
  });

  it('exports each account and copies the stored files, then puts them back', async () => {
    const report = await runBackup({ url, secretKey, out, now: new Date('2026-12-14T04:00:00Z') });
    expect(report.accounts).toBeGreaterThanOrEqual(1);

    const account = join(out, 'export', email);
    const markdown = await readFile(join(account, 'fiches/Guitare/Wonderwall.md'), 'utf8');
    expect(markdown).toContain('type: "Morceau"\nespaces:\n  - "Guitare"\nCapo: 2\n');
    expect(markdown).toContain('- [Tab.pdf](Wonderwall/Tab.pdf) · PDF');
    expect(await readFile(join(account, 'fiches/Guitare/Wonderwall/Tab.pdf'), 'utf8')).toBe(
      '%PDF-1.7 tab',
    );
    const data = JSON.parse(await readFile(join(account, 'data.json'), 'utf8')) as {
      tables: Record<string, { owner_id?: string; id?: string }[]>;
    };
    expect(data.tables.entries).toHaveLength(1);
    // The account's own rows only, the secret key notwithstanding.
    const owners = Object.values(data.tables)
      .flat()
      .map((row) => row.owner_id ?? row.id);
    expect(new Set(owners)).toEqual(new Set([userId]));
    expect(await readFile(join(account, 'LISEZMOI.md'), 'utf8')).toContain(
      '1 fiche, 1 fichier joint.',
    );
    const stored = join(out, 'stockage', 'files', userId, fileId);
    expect(await readFile(stored, 'utf8')).toBe('%PDF-1.7 tab');

    // Lost from the storage, the file comes back from the backup, with its type.
    const admin = adminClient(url, secretKey);
    await admin.storage.from('files').remove([`${userId}/${fileId}`]);
    expect(
      (await admin.storage.from('files').download(`${userId}/${fileId}`)).error,
    ).not.toBeNull();
    const restored = await restoreFiles({ url, secretKey, folder: join(out, 'stockage') });
    expect(restored.uploaded).toBeGreaterThanOrEqual(1);
    const back = await admin.storage.from('files').download(`${userId}/${fileId}`);
    expect(await back.data?.text()).toBe('%PDF-1.7 tab');
    expect(back.data?.type).toBe('application/pdf');

    // On R2 since 2026-12-29: the files are read there first, then from the storage of Supabase.
    const key = `${userId}/${fileId}`;
    const r2 = memoryStore();
    r2.objects.set(key, { text: '%PDF-1.7 tab (R2)' });
    await admin.storage.from('files').remove([key]);
    await runBackup({ url, secretKey, out, files: r2.store });
    expect(r2.checks()).toBe(1);
    expect(await readFile(stored, 'utf8')).toBe('%PDF-1.7 tab (R2)');
    expect(await readFile(join(account, 'fiches/Guitare/Wonderwall/Tab.pdf'), 'utf8')).toBe(
      '%PDF-1.7 tab (R2)',
    );
    // Lost from R2 as well, the file is named as missing, and the backup goes on.
    r2.objects.clear();
    await runBackup({ url, secretKey, out, files: r2.store });
    expect(await readFile(join(account, 'LISEZMOI.md'), 'utf8')).toContain(
      'Fichiers introuvables dans le stockage',
    );
    await expect(stat(stored)).rejects.toThrow();
    // Back from an older backup, into R2, with the type of its row.
    await mkdir(dirname(stored), { recursive: true });
    await writeFile(stored, '%PDF-1.7 tab');
    await restoreFiles({ url, secretKey, folder: join(out, 'stockage'), files: r2.store });
    expect(r2.checks()).toBe(3);
    expect(r2.objects.get(key)).toEqual({ text: '%PDF-1.7 tab', type: 'application/pdf' });

    // The next backup starts afresh: what is gone is gone from it too.
    await admin.from('entries').delete().eq('owner_id', userId);
    await runBackup({ url, secretKey, out });
    await expect(stat(join(account, 'fiches/Guitare/Wonderwall.md'))).rejects.toThrow();
  });
});
