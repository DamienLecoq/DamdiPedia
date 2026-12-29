import type { ApiConfig, Database } from '@damdipedia/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** The bucket of Supabase Storage where the files were kept before R2. */
const LEGACY_BUCKET = 'files';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What the file routes read in the base and in the old storage, always with the user's rights: a
 * file of another account is not found.
 */
export interface FileRows {
  /** The row of a file, with the type it was added with. */
  find(id: string): Promise<{ id: string; mime: string | null } | null>;
  /** Stored contents whose file went (public.storage_cleanup), oldest first. */
  queued(limit: number): Promise<{ id: number; path: string }[]>;
  /** These contents are deleted: their rows go. */
  dequeue(ids: number[]): Promise<void>;
  /** Names of the objects still in the old storage, in the folder of an account. */
  legacyList(folder: string, limit: number): Promise<string[]>;
  /** An object of the old storage, or null when it has none at this path. */
  legacyRead(path: string): Promise<Blob | null>;
  /** Deletes objects of the old storage; a path it no longer has is no error. */
  legacyRemove(paths: string[]): Promise<void>;
}

export class FileRowsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FileRowsError';
  }
}

function failed(error: { message: string } | null): void {
  if (error) throw new FileRowsError(error.message);
}

export function createFileRows(config: ApiConfig, accessToken: string): FileRows {
  const supabase: SupabaseClient<Database> = createClient<Database>(
    config.SUPABASE_URL,
    config.SUPABASE_PUBLISHABLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    },
  );

  return {
    async find(id) {
      const result = await supabase.from('files').select('id, mime').eq('id', id).maybeSingle();
      failed(result.error);
      return result.data;
    },

    async queued(limit) {
      const result = await supabase
        .from('storage_cleanup')
        .select('id, path')
        .eq('bucket', LEGACY_BUCKET)
        .order('id')
        .limit(limit);
      failed(result.error);
      return result.data ?? [];
    },

    async dequeue(ids) {
      if (ids.length === 0) return;
      failed((await supabase.from('storage_cleanup').delete().in('id', ids)).error);
    },

    async legacyList(folder, limit) {
      const result = await supabase.storage
        .from(LEGACY_BUCKET)
        .list(folder, { limit, sortBy: { column: 'name', order: 'asc' } });
      failed(result.error);
      return (result.data ?? []).map((item) => item.name).filter((name) => UUID.test(name));
    },

    async legacyRead(path) {
      const result = await supabase.storage.from(LEGACY_BUCKET).download(path);
      if (!result.error) return result.data;
      const error = result.error as { message: string; status?: number; statusCode?: string };
      const status = Number(error.status ?? error.statusCode ?? 0);
      // The storage says 400 for an object it does not have.
      if (status === 400 || status === 404 || /not.?found/i.test(error.message)) return null;
      throw new FileRowsError(error.message);
    },

    async legacyRemove(paths) {
      if (paths.length === 0) return;
      failed((await supabase.storage.from(LEGACY_BUCKET).remove(paths)).error);
    },
  };
}
