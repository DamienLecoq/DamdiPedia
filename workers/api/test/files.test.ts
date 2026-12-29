import { describe, expect, it, vi } from 'vitest';
import { handleRequest, type Deps } from '../src/app';
import type { Env } from '../src/env';
import { MOVE_BATCH } from '../src/files/route';
import type { FileRows } from '../src/files/rows';
import { linkExpiry } from '../src/files/sign';
import { fakeRepos, fakeStore, sequentialIds } from './fixtures';

const API = 'https://api.example.workers.dev';
const APP_ORIGIN = 'https://damdipedia-web.example.workers.dev';
const NOW = Date.parse('2026-12-29T10:20:00Z');
const FILE = '0f4a3c1e-8b2d-4c5e-9f6a-7b8c9d0e1f2a';
const OTHER_FILE = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

interface Stored {
  data: Uint8Array;
  contentType: string | undefined;
  etag: string;
}

/** An in-memory R2 bucket: what the routes use of it. */
class FakeBucket {
  readonly objects = new Map<string, Stored>();
  private version = 0;

  private object(key: string, stored: Stored, withBody: boolean) {
    const base = {
      key,
      size: stored.data.byteLength,
      etag: stored.etag,
      httpEtag: `"${stored.etag}"`,
      httpMetadata: { contentType: stored.contentType },
    };
    if (!withBody) return base;
    return {
      ...base,
      body: new Blob([stored.data]).stream(),
      arrayBuffer: () => Promise.resolve(stored.data.slice().buffer),
    };
  }

  head = vi.fn((key: string) => {
    const stored = this.objects.get(key);
    return Promise.resolve(stored ? this.object(key, stored, false) : null);
  });

  get = vi.fn((key: string, options?: { onlyIf?: Headers }) => {
    const stored = this.objects.get(key);
    if (!stored) return Promise.resolve(null);
    const unchanged = options?.onlyIf?.get('If-None-Match') === `"${stored.etag}"`;
    return Promise.resolve(this.object(key, stored, !unchanged));
  });

  put = vi.fn(
    async (
      key: string,
      value: ReadableStream | Blob | string,
      options?: { httpMetadata?: { contentType?: string } },
    ) => {
      const data = new Uint8Array(await new Response(value).arrayBuffer());
      this.version += 1;
      this.objects.set(key, {
        data,
        contentType: options?.httpMetadata?.contentType,
        etag: `v${this.version}`,
      });
      return null;
    },
  );

  delete = vi.fn((keys: string | string[]) => {
    for (const key of Array.isArray(keys) ? keys : [keys]) this.objects.delete(key);
    return Promise.resolve();
  });

  text(key: string): string | undefined {
    const stored = this.objects.get(key);
    return stored ? new TextDecoder().decode(stored.data) : undefined;
  }
}

/** The rows of user-a and the old storage, in memory. */
function fakeRows(
  options: {
    files?: Record<string, string | null>;
    queued?: { id: number; path: string }[];
    legacy?: Record<string, Blob>;
  } = {},
) {
  const legacy = new Map(Object.entries(options.legacy ?? {}));
  const queued = [...(options.queued ?? [])];
  const rows = {
    legacy,
    queued,
    find: vi.fn((id: string) =>
      Promise.resolve(
        options.files && id in options.files ? { id, mime: options.files[id] ?? null } : null,
      ),
    ),
    dequeue: vi.fn((ids: number[]) => {
      for (const id of ids) {
        const at = queued.findIndex((row) => row.id === id);
        if (at >= 0) queued.splice(at, 1);
      }
      return Promise.resolve();
    }),
    legacyList: vi.fn((folder: string, limit: number) =>
      Promise.resolve(
        [...legacy.keys()]
          .filter((path) => path.startsWith(`${folder}/`))
          .map((path) => path.slice(folder.length + 1))
          .sort()
          .slice(0, limit),
      ),
    ),
    legacyRead: vi.fn((path: string) => Promise.resolve(legacy.get(path) ?? null)),
    legacyRemove: vi.fn((paths: string[]) => {
      for (const path of paths) legacy.delete(path);
      return Promise.resolve();
    }),
  };
  const fileRows: FileRows = {
    find: rows.find,
    queued: (limit: number) => Promise.resolve(queued.slice(0, limit)),
    dequeue: rows.dequeue,
    legacyList: rows.legacyList,
    legacyRead: rows.legacyRead,
    legacyRemove: rows.legacyRemove,
  };
  return { ...rows, fileRows };
}

function setup(
  options: {
    bucket?: FakeBucket | null;
    rows?: ReturnType<typeof fakeRows>;
    allowed?: boolean;
    key?: string | undefined;
  } = {},
) {
  const bucket = options.bucket === undefined ? new FakeBucket() : options.bucket;
  const rows = options.rows ?? fakeRows();
  const limiter = { limit: vi.fn(() => Promise.resolve({ success: options.allowed ?? true })) };
  const env: Env = {
    SUPABASE_URL: 'https://abcd.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
    ALLOWED_ORIGINS: APP_ORIGIN,
    GEMINI_MODEL: 'gemini-test',
    GEMINI_API_KEY: 'gemini-secret-key-value',
    FILE_URL_KEY: 'key' in options ? options.key : 'file-url-secret-for-tests',
    AI_RATE_LIMITER: { limit: vi.fn(() => Promise.resolve({ success: true })) },
    MCP_RATE_LIMITER: { limit: vi.fn(() => Promise.resolve({ success: true })) },
    FILES_RATE_LIMITER: limiter,
    ...(bucket ? { FILES: bucket as unknown as R2Bucket } : {}),
  };
  const deps: Deps = {
    verifyToken: vi.fn((token: string) =>
      Promise.resolve(token === 'valid-token' ? { id: 'user-a' } : null),
    ),
    verifyMcpToken: vi.fn(() => Promise.resolve(null)),
    createAi: () => {
      throw new Error('no AI for the files');
    },
    createStore: vi.fn(() => fakeStore()),
    newId: sequentialIds(),
    repos: fakeRepos(),
    github: vi.fn(() => Promise.resolve(new Response(null, { status: 404 }))),
    readPlaylist: vi.fn(() => Promise.resolve(null)),
    readVideos: vi.fn(() => Promise.resolve([])),
    fileRows: vi.fn(() => rows.fileRows),
    now: () => NOW,
  };
  const call = (path: string, init: RequestInit = {}, token: string | null = 'valid-token') => {
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return handleRequest(new Request(`${API}${path}`, { ...init, headers }), env, deps);
  };
  return { bucket, rows, limiter, env, deps, call };
}

function upload(content: string, type: string, id = FILE): RequestInit & { path: string } {
  return {
    path: `/files/upload?id=${id}`,
    method: 'POST',
    body: content,
    headers: {
      'Content-Type': type,
      'Content-Length': String(new TextEncoder().encode(content).byteLength),
      Origin: APP_ORIGIN,
    },
  };
}

async function linksFor(
  call: ReturnType<typeof setup>['call'],
  files: { id: string; download?: string }[],
): Promise<Record<string, string>> {
  const response = await call('/files/urls', {
    method: 'POST',
    body: JSON.stringify({ files }),
    headers: { 'Content-Type': 'application/json' },
  });
  expect(response.status).toBe(200);
  return (await response.json<{ urls: Record<string, string> }>()).urls;
}

describe('files: sending', () => {
  it('stores the content of a file with the type its row gives, once', async () => {
    const { bucket, call } = setup({ rows: fakeRows({ files: { [FILE]: 'application/pdf' } }) });
    const { path, ...init } = upload('%PDF-1.7 cours', 'application/octet-stream');

    const response = await call(path, init);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ stored: true });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN);
    expect(bucket?.text(`user-a/${FILE}`)).toBe('%PDF-1.7 cours');
    expect(bucket?.objects.get(`user-a/${FILE}`)?.contentType).toBe('application/pdf');

    // Never replaced in place: a backup's import learns it is already there.
    const again = upload('autre', 'application/pdf');
    const second = await call(again.path, again);
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ error: { code: 'file_exists' } });
    expect(bucket?.text(`user-a/${FILE}`)).toBe('%PDF-1.7 cours');
  });

  it('takes the type sent when the row has none, among the types the app takes', async () => {
    const { bucket, call } = setup({ rows: fakeRows({ files: { [FILE]: null } }) });
    const markdown = upload('# Notes', 'text/markdown');
    expect((await call(markdown.path, markdown)).status).toBe(200);
    expect(bucket?.objects.get(`user-a/${FILE}`)?.contentType).toBe('text/markdown');

    const { call: other } = setup({ rows: fakeRows({ files: { [FILE]: null } }) });
    const page = upload('<script>', 'text/html');
    const refused = await other(page.path, page);
    expect(refused.status).toBe(415);
  });

  it('refuses a file without its row, too big, or with a bad id', async () => {
    const { bucket, call } = setup({ rows: fakeRows({ files: {} }) });
    const orphan = upload('x', 'application/pdf');
    expect((await call(orphan.path, orphan)).status).toBe(404);

    const big = upload('x', 'application/pdf');
    const tooBig = await call(big.path, {
      ...big,
      headers: { ...big.headers, 'Content-Length': String(50 * 1024 * 1024 + 1) },
    });
    expect(tooBig.status).toBe(413);
    expect(await tooBig.json()).toMatchObject({ error: { code: 'too_large' } });

    const bad = upload('x', 'application/pdf', '../autre');
    expect((await call(bad.path, bad)).status).toBe(400);
    expect(bucket?.put).not.toHaveBeenCalled();
  });

  it('needs a signed-in user, the bucket, and keeps to the rate limit', async () => {
    const signedOut = setup();
    const send = upload('x', 'application/pdf');
    expect((await signedOut.call(send.path, send, null)).status).toBe(401);
    expect((await signedOut.call(send.path, send, 'bad-token')).status).toBe(401);

    const noBucket = setup({ bucket: null });
    const unavailable = await noBucket.call(send.path, send);
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toMatchObject({ error: { code: 'files_unavailable' } });

    const limited = setup({ allowed: false });
    expect((await limited.call(send.path, send)).status).toBe(429);
    expect(limited.limiter.limit).toHaveBeenCalledWith({ key: 'user-a' });

    expect((await setup().call('/files/upload', { method: 'GET' })).status).toBe(405);
    expect((await setup().call('/files/other', { method: 'POST' })).status).toBe(404);
  });
});

describe('files: reading', () => {
  it('reads a file of the account from R2, text in UTF-8', async () => {
    const bucket = new FakeBucket();
    await bucket.put(`user-a/${FILE}`, 'Leçon 1', { httpMetadata: { contentType: 'text/plain' } });
    const { call } = setup({ bucket });

    const response = await call(`/files/content?id=${FILE}`, { headers: { Origin: APP_ORIGIN } });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).toBe('Leçon 1');
  });

  it('reads a file not moved yet from the old storage, else says it is missing', async () => {
    const rows = fakeRows({
      legacy: { [`user-a/${FILE}`]: new Blob(['%PDF ancien'], { type: 'application/pdf' }) },
    });
    const { call } = setup({ rows });

    const old = await call(`/files/content?id=${FILE}`);
    expect(old.status).toBe(200);
    expect(old.headers.get('Content-Type')).toBe('application/pdf');
    expect(await old.text()).toBe('%PDF ancien');
    expect(rows.legacyRead).toHaveBeenCalledWith(`user-a/${FILE}`);

    const missing = await call(`/files/content?id=${OTHER_FILE}`);
    expect(missing.status).toBe(404);
    expect((await call('/files/content?id=x')).status).toBe(400);
  });
});

describe('files: links', () => {
  it('signs links that open the file, inline or downloaded under its name', async () => {
    const bucket = new FakeBucket();
    await bucket.put(`user-a/${FILE}`, 'png', { httpMetadata: { contentType: 'image/png' } });
    const { call } = setup({ bucket });

    const urls = await linksFor(call, [
      { id: FILE },
      { id: OTHER_FILE, download: 'Cours été.pdf' },
    ]);
    const link = new URL(urls[FILE] ?? '');
    expect(link.origin + link.pathname).toBe(`${API}/files/signed`);
    expect(link.searchParams.get('key')).toBe(`user-a/${FILE}`);
    expect(Number(link.searchParams.get('exp'))).toBe(linkExpiry(NOW));

    // A plain link: no token.
    const opened = await call(`${link.pathname}${link.search}`, {}, null);
    expect(opened.status).toBe(200);
    expect(opened.headers.get('Content-Type')).toBe('image/png');
    expect(opened.headers.get('Content-Disposition')).toBe('inline');
    expect(opened.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(opened.headers.get('Cache-Control')).toBe(
      `private, max-age=${linkExpiry(NOW) - NOW / 1000}`,
    );
    expect(await opened.text()).toBe('png');

    // The browser has it already.
    const etag = opened.headers.get('ETag') ?? '';
    const cached = await call(
      `${link.pathname}${link.search}`,
      { headers: { 'If-None-Match': etag } },
      null,
    );
    expect(cached.status).toBe(304);

    await bucket.put(`user-a/${OTHER_FILE}`, '%PDF', {
      httpMetadata: { contentType: 'application/pdf' },
    });
    const download = new URL(urls[OTHER_FILE] ?? '');
    const downloaded = await call(`${download.pathname}${download.search}`, {}, null);
    expect(downloaded.headers.get('Content-Disposition')).toBe(
      `attachment; filename="Cours _t_.pdf"; filename*=UTF-8''Cours%20%C3%A9t%C3%A9.pdf`,
    );
  });

  it('refuses a link changed, expired, or made without the secret', async () => {
    const bucket = new FakeBucket();
    await bucket.put(`user-a/${FILE}`, 'png', { httpMetadata: { contentType: 'image/png' } });
    await bucket.put(`user-b/${FILE}`, 'autre', { httpMetadata: { contentType: 'image/png' } });
    const { call, deps } = setup({ bucket });
    const link = new URL((await linksFor(call, [{ id: FILE }]))[FILE] ?? '');

    // Another account's file, with the same signature.
    const changed = new URL(link);
    changed.searchParams.set('key', `user-b/${FILE}`);
    const refused = await call(`${changed.pathname}${changed.search}`, {}, null);
    expect(refused.status).toBe(403);

    // Later than the end of the link.
    deps.now = () => linkExpiry(NOW) * 1000 + 1000;
    expect((await call(`${link.pathname}${link.search}`, {}, null)).status).toBe(403);

    const withoutKey = setup({ bucket, key: undefined });
    const unavailable = await withoutKey.call('/files/urls', {
      method: 'POST',
      body: JSON.stringify({ files: [{ id: FILE }] }),
    });
    expect(unavailable.status).toBe(503);
    expect((await withoutKey.call(`${link.pathname}${link.search}`, {}, null)).status).toBe(503);
  });

  it('asks for a valid list of files', async () => {
    const { call } = setup();
    const bad = await call('/files/urls', {
      method: 'POST',
      body: JSON.stringify({ files: [{ id: 'nope' }] }),
    });
    expect(bad.status).toBe(400);
    expect((await call('/files/urls', { method: 'POST', body: '{}' })).status).toBe(400);
  });
});

describe('files: cleaning up and moving', () => {
  it('deletes the contents of the files that went, in R2 and in the old storage', async () => {
    const bucket = new FakeBucket();
    await bucket.put(`user-a/${FILE}`, 'x', { httpMetadata: { contentType: 'image/png' } });
    const rows = fakeRows({
      queued: [
        { id: 1, path: `user-a/${FILE}` },
        { id: 2, path: `user-a/${OTHER_FILE}` },
      ],
      legacy: { [`user-a/${OTHER_FILE}`]: new Blob(['old']) },
    });
    const { call } = setup({ bucket, rows });

    const response = await call('/files/cleanup', { method: 'POST' });
    expect(await response.json()).toEqual({ removed: 2 });
    expect(bucket.objects.size).toBe(0);
    expect(rows.legacy.size).toBe(0);
    expect(rows.queued).toEqual([]);
    expect(await (await call('/files/cleanup', { method: 'POST' })).json()).toEqual({
      removed: 0,
    });
  });

  it('moves the files of the old storage to R2, a few at a time, with their type', async () => {
    const legacy: Record<string, Blob> = {};
    const ids = Array.from(
      { length: MOVE_BATCH + 1 },
      (_, index) => `0000000${index}-8b2d-4c5e-9f6a-7b8c9d0e1f2a`,
    );
    for (const id of ids) {
      legacy[`user-a/${id}`] = new Blob([`contenu ${id}`], { type: 'text/plain;charset=UTF-8' });
    }
    const rows = fakeRows({ legacy });
    const bucket = new FakeBucket();
    const { call } = setup({ bucket, rows });

    expect(await (await call('/files/move', { method: 'POST' })).json()).toEqual({
      moved: MOVE_BATCH,
      left: true,
    });
    expect(await (await call('/files/move', { method: 'POST' })).json()).toEqual({
      moved: 1,
      left: false,
    });
    expect(await (await call('/files/move', { method: 'POST' })).json()).toEqual({
      moved: 0,
      left: false,
    });
    expect(rows.legacy.size).toBe(0);
    expect(bucket.objects.size).toBe(ids.length);
    expect(bucket.text(`user-a/${ids[0]}`)).toBe(`contenu ${ids[0]}`);
    expect(bucket.objects.get(`user-a/${ids[0]}`)?.contentType).toBe('text/plain');
    expect(rows.legacyList).toHaveBeenCalledWith('user-a', MOVE_BATCH);
  });
});
