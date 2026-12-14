/**
 * The weekly backup (spec 13), apart from the dump of the database: for each account, the same
 * export as « Tout exporter » (Markdown, data.json, files), and an exact copy of the stored files,
 * which a database dump does not hold. Runs with the secret key, which reads every account.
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

/** Folders the backup rewrites each time: what was deleted since disappears from them. */
export const EXPORT_FOLDER = 'export';
export const STORAGE_FOLDER = 'stockage';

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
}): Promise<BackupReport> {
  const admin = adminClient(options.url, options.secretKey);
  const exportedAt = (options.now ?? new Date()).toISOString();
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
      const content = await download(admin, file.bucket, file.storagePath);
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
 */
export async function restoreFiles(options: {
  url: string;
  secretKey: string;
  folder: string;
}): Promise<RestoreReport> {
  const admin = adminClient(options.url, options.secretKey);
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
    const result = await admin.storage
      .from(bucket)
      .upload(rest.join('/'), content, { contentType, upsert: true });
    if (result.error) throw new Error(`Envoi de ${file} refusé : ${result.error.message}`);
    report.uploaded += 1;
  }
  return report;
}
