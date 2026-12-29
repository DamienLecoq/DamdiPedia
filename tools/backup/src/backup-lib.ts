/**
 * The daily backup (spec 13), apart from the dump of the database: for each account, the same
 * export as « Tout exporter » (Markdown, data.json, files), and an exact copy of the stored files,
 * which a database dump does not hold. Runs with the secret key, which reads every account.
 *
 * The stored files are on Cloudflare R2 since 2026-12-29, read through its S3 API with a token
 * of the bucket; the ones not moved yet are still read from the storage of Supabase.
 */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import {
  EXPORT_PAGE_SIZE,
  EXPORT_README,
  EXPORT_TABLE_KEYS,
  EXPORT_TABLES,
  emptyExportTables,
  exportReadme,
  exportRow,
  planExport,
  safeName,
  type Database,
  type ExportTables,
} from '@damdipedia/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AwsClient } from 'aws4fetch';

/** Folders the backup rewrites each time: what was deleted since disappears from them. */
export const EXPORT_FOLDER = 'export';
export const STORAGE_FOLDER = 'stockage';

/** The bucket of the stored files on R2: the one of workers/api/wrangler.jsonc. */
export const R2_BUCKET = 'damdipedia-fichiers';

/** How to reach R2 through its S3 API (docs/setup.md, section 12). */
export interface R2Settings {
  /** The S3 address of the Cloudflare account: https://<account id>.r2.cloudflarestorage.com */
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** The stored files of R2, by their key: `<owner id>/<file id>`, the `path` of their row. */
export interface FileStore {
  /** Stops with a clear message when the bucket cannot be read: a wrong token or address. */
  check(): Promise<void>;
  /** The content, or null when the bucket does not have it. */
  read(key: string): Promise<Uint8Array | null>;
  write(key: string, content: Uint8Array, contentType: string): Promise<void>;
}

function r2Failure(status: number): string {
  return status === 401 || status === 403
    ? `accès refusé (HTTP ${status}) : vérifie R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY et les droits du jeton sur le bucket ${R2_BUCKET}`
    : `HTTP ${status}`;
}

/** R2 through its S3 API. The client retries the busy answers (5xx, 429); a network failure once. */
export function r2Store(settings: R2Settings, bucket = R2_BUCKET): FileStore {
  let origin: string;
  try {
    // The address shown with the bucket ends with its name: only the account's part is kept.
    origin = new URL(settings.endpoint).origin;
  } catch {
    throw new Error(
      'R2_ENDPOINT n’est pas une adresse (https://<compte>.r2.cloudflarestorage.com).',
    );
  }
  const client = new AwsClient({
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    service: 's3',
    region: 'auto',
    retries: 3,
  });
  const keyUrl = (key: string) =>
    `${origin}/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;
  const send = async (url: string, init?: RequestInit): Promise<Response> => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await client.fetch(url, init);
      } catch (error) {
        if (attempt >= 2) throw error;
      }
    }
  };
  /** A 404 says the file is missing, unless the bucket itself is: then nothing could be read. */
  const missingBucket = async (response: Response) =>
    (await response.text()).includes('NoSuchBucket');

  return {
    async check() {
      const response = await send(`${origin}/${bucket}?list-type=2&max-keys=1`);
      if (response.ok) return;
      if (response.status === 404 && (await missingBucket(response)))
        throw new Error(`Bucket ${bucket} introuvable sur R2 : vérifie R2_ENDPOINT.`);
      throw new Error(`Bucket ${bucket} illisible sur R2 : ${r2Failure(response.status)}.`);
    },
    async read(key) {
      const response = await send(keyUrl(key));
      if (response.ok) return new Uint8Array(await response.arrayBuffer());
      if (response.status === 404) {
        if (await missingBucket(response))
          throw new Error(`Bucket ${bucket} introuvable sur R2 : vérifie R2_ENDPOINT.`);
        return null;
      }
      throw new Error(`Fichier ${key} illisible sur R2 : ${r2Failure(response.status)}.`);
    },
    async write(key, content, contentType) {
      const response = await send(keyUrl(key), {
        method: 'PUT',
        body: content,
        headers: { 'Content-Type': contentType },
      });
      await response.body?.cancel();
      if (!response.ok)
        throw new Error(`Envoi de ${key} vers R2 refusé : ${r2Failure(response.status)}.`);
    },
  };
}

export interface BackupReport {
  accounts: number;
  entries: number;
  files: number;
  /** Files whose row exists but whose content the storage no longer has. */
  missing: number;
}

export function adminClient(url: string, secretKey: string): SupabaseClient<Database> {
  return createClient<Database>(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function accounts(
  admin: SupabaseClient<Database>,
): Promise<{ id: string; email: string | null }[]> {
  const found: { id: string; email: string | null }[] = [];
  for (let page = 1; ; page += 1) {
    const result = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (result.error) throw new Error(`Comptes illisibles : ${result.error.message}`);
    found.push(...result.data.users.map((user) => ({ id: user.id, email: user.email ?? null })));
    if (result.data.users.length < 1000) return found;
  }
}

/** Every row of one account, as the app reads its own with « Tout exporter ». */
export async function accountTables(
  admin: SupabaseClient<Database>,
  ownerId: string,
): Promise<ExportTables> {
  const tables = emptyExportTables();
  for (const table of EXPORT_TABLES) {
    const keys = EXPORT_TABLE_KEYS[table];
    for (let from = 0; ; from += EXPORT_PAGE_SIZE) {
      let query = admin.from(table).select('*').eq(keys.owner, ownerId);
      for (const column of keys.order) query = query.order(column);
      const result = await query.range(from, from + EXPORT_PAGE_SIZE - 1);
      if (result.error) throw new Error(`Table ${table} illisible : ${result.error.message}`);
      const rows = result.data as Record<string, unknown>[];
      tables[table].push(...rows.map(exportRow));
      if (rows.length < EXPORT_PAGE_SIZE) break;
    }
  }
  return tables;
}

async function write(path: string, data: string | Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
}

/** A stored file, or null when the storage no longer has it. Retried once on another failure. */
async function download(
  admin: SupabaseClient<Database>,
  bucket: string,
  path: string,
): Promise<Uint8Array | null> {
  for (let attempt = 1; ; attempt += 1) {
    const result = await admin.storage.from(bucket).download(path);
    if (!result.error) return new Uint8Array(await result.data.arrayBuffer());
    const status = Number(
      (result.error as { status?: number; statusCode?: string }).status ??
        (result.error as { statusCode?: string }).statusCode ??
        0,
    );
    if (status === 404 || status === 400 || /not.?found/i.test(result.error.message)) return null;
    if (attempt >= 2)
      throw new Error(`Fichier ${bucket}/${path} illisible : ${result.error.message}`);
  }
}

/** The folder of an account: its address, which says whose it is. */
function accountFolder(account: { id: string; email: string | null }): string {
  return safeName(account.email ?? account.id, account.id, 120);
}

export async function runBackup(options: {
  url: string;
  secretKey: string;
  out: string;
  now?: Date;
  /** R2, read first; without it, only the storage of Supabase is read. */
  files?: FileStore;
}): Promise<BackupReport> {
  const admin = adminClient(options.url, options.secretKey);
  const exportedAt = (options.now ?? new Date()).toISOString();
  // Before anything is rewritten: a wrong token keeps the last backup whole.
  await options.files?.check();
  await rm(join(options.out, EXPORT_FOLDER), { recursive: true, force: true });
  await rm(join(options.out, STORAGE_FOLDER), { recursive: true, force: true });

  const report: BackupReport = { accounts: 0, entries: 0, files: 0, missing: 0 };
  for (const account of await accounts(admin)) {
    const tables = await accountTables(admin, account.id);
    const plan = planExport(tables, exportedAt);
    const root = join(options.out, EXPORT_FOLDER, accountFolder(account));
    for (const { path, text } of plan.texts) await write(join(root, path), text);

    const missing: string[] = [];
    for (const file of plan.files) {
      const content =
        (await options.files?.read(file.storagePath)) ??
        (await download(admin, file.bucket, file.storagePath));
      if (!content) {
        missing.push(file.path);
        continue;
      }
      await write(join(options.out, STORAGE_FOLDER, file.bucket, file.storagePath), content);
      await write(join(root, file.path), content);
    }
    await write(join(root, EXPORT_README), exportReadme(plan, exportedAt, missing));

    report.accounts += 1;
    report.entries += plan.entryCount;
    report.files += plan.files.length - missing.length;
    report.missing += missing.length;
  }
  return report;
}

async function listFiles(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join('/'));
}

export interface RestoreReport {
  uploaded: number;
  /** Files of the backup that no row of the restored base describes: left aside. */
  unknown: string[];
}

/**
 * Puts the stored files of a backup back into a project whose base was restored: each file of
 * `stockage/<bucket>/<path>` goes back to its place, with the type its row in `files` gives.
 * Into R2 when it is given, else into the storage of Supabase, from which the app moves them to
 * R2 when their owner next opens it.
 */
export async function restoreFiles(options: {
  url: string;
  secretKey: string;
  folder: string;
  files?: FileStore;
}): Promise<RestoreReport> {
  const admin = adminClient(options.url, options.secretKey);
  await options.files?.check();
  const types = new Map<string, string>();
  for (let from = 0; ; from += EXPORT_PAGE_SIZE) {
    const result = await admin
      .from('files')
      .select('bucket, path, mime')
      .order('id')
      .range(from, from + EXPORT_PAGE_SIZE - 1);
    if (result.error) throw new Error(`Table files illisible : ${result.error.message}`);
    const rows = result.data as { bucket: string; path: string; mime: string | null }[];
    for (const row of rows)
      types.set(`${row.bucket}/${row.path}`, row.mime ?? 'application/octet-stream');
    if (rows.length < EXPORT_PAGE_SIZE) break;
  }

  const report: RestoreReport = { uploaded: 0, unknown: [] };
  for (const file of await listFiles(options.folder)) {
    const contentType = types.get(file);
    if (!contentType) {
      report.unknown.push(file);
      continue;
    }
    const [bucket = '', ...rest] = file.split('/');
    const content = await readFile(join(options.folder, file));
    if (options.files) {
      await options.files.write(rest.join('/'), content, contentType);
    } else {
      const result = await admin.storage
        .from(bucket)
        .upload(rest.join('/'), content, { contentType, upsert: true });
      if (result.error) throw new Error(`Envoi de ${file} refusé : ${result.error.message}`);
    }
    report.uploaded += 1;
  }
  return report;
}
