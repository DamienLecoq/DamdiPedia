import {
  API_ROUTES,
  apiErrorBodySchema,
  fileCleanupResponseSchema,
  fileMoveResponseSchema,
  fileUrlsResponseSchema,
  FILE_URLS_MAX,
} from '@damdipedia/shared';
import { RepoError } from './repo';

/**
 * The stored files of the entries, through the `api` Worker (R2, lot added on 2026-12-29): the
 * browser never reaches the storage itself. Fails with RepoError, as the rest of the repo.
 */
export interface FileApi {
  /** Stores the content of a file whose row exists: 'exists' when it is already stored. */
  put(id: string, content: Blob, contentType: string | null): Promise<'stored' | 'exists'>;
  /** The content of a file. */
  read(id: string): Promise<Blob>;
  /** Links that open files, or download them under a name, for an hour at least; by file id. */
  urls(files: readonly { id: string; download?: string }[]): Promise<Record<string, string>>;
  /** Deletes the stored contents of files that went; returns how many. */
  cleanUp(): Promise<number>;
  /** Moves a few files from the storage of Supabase to R2: how many, and whether more wait. */
  move(): Promise<{ moved: number; left: boolean }>;
}

function failure(status: number, message: string): RepoError {
  if (status === 404) return new RepoError('not_found', message);
  if (status === 413 || status === 415) return new RepoError('file_refused', message);
  return new RepoError('unknown', message);
}

export function createFileApi(apiUrl: string, accessToken: () => Promise<string | null>): FileApi {
  /** `stored`: a 409 says the content is stored already, which is not a failure when sending. */
  async function call(path: string, init: RequestInit = {}, stored = false): Promise<Response> {
    const token = await accessToken();
    if (!token) throw new RepoError('unknown', 'signed out');
    let response: Response;
    try {
      response = await fetch(`${apiUrl}${path}`, {
        ...init,
        headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` },
      });
    } catch (error) {
      throw new RepoError('network', error instanceof Error ? error.message : 'network');
    }
    if (response.ok || (stored && response.status === 409)) return response;
    const parsed = apiErrorBodySchema.safeParse(await response.json().catch(() => null));
    throw failure(
      response.status,
      parsed.success ? parsed.data.error.message : `HTTP ${response.status}`,
    );
  }

  async function body(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      throw new RepoError('unknown', 'bad answer');
    }
  }

  return {
    async put(id, content, contentType) {
      const response = await call(
        `${API_ROUTES.fileUpload}?id=${encodeURIComponent(id)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': contentType ?? (content.type || 'application/octet-stream') },
          body: content,
        },
        true,
      );
      return response.status === 409 ? 'exists' : 'stored';
    },

    async read(id) {
      const response = await call(`${API_ROUTES.fileContent}?id=${encodeURIComponent(id)}`);
      return response.blob();
    },

    async urls(files) {
      const urls: Record<string, string> = {};
      for (let start = 0; start < files.length; start += FILE_URLS_MAX) {
        const response = await call(API_ROUTES.fileUrls, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ files: files.slice(start, start + FILE_URLS_MAX) }),
        });
        const parsed = fileUrlsResponseSchema.safeParse(await body(response));
        if (!parsed.success) throw new RepoError('unknown', 'bad answer');
        Object.assign(urls, parsed.data.urls);
      }
      return urls;
    },

    async cleanUp() {
      const response = await call(API_ROUTES.fileCleanup, { method: 'POST' });
      const parsed = fileCleanupResponseSchema.safeParse(await body(response));
      if (!parsed.success) throw new RepoError('unknown', 'bad answer');
      return parsed.data.removed;
    },

    async move() {
      const response = await call(API_ROUTES.fileMove, { method: 'POST' });
      const parsed = fileMoveResponseSchema.safeParse(await body(response));
      if (!parsed.success) throw new RepoError('unknown', 'bad answer');
      return parsed.data;
    },
  };
}
