import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFileApi, type FileApi } from '../src/data/file-api';
import { RepoError, repoErrorCode } from '../src/data/repo';
import { createSupabaseRepo } from '../src/data/supabase-repo';

const API = 'https://api.example.workers.dev';
const FILE = '0f4a3c1e-8b2d-4c5e-9f6a-7b8c9d0e1f2a';

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function stubFetch(...responses: (Response | Error)[]) {
  const fetch = vi.fn((_url: string, _init?: RequestInit) => {
    const next = responses.shift();
    if (!next) throw new Error('no more answers');
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'none';
  } catch (error) {
    expect(error).toBeInstanceOf(RepoError);
    return repoErrorCode(error);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('file API', () => {
  const files = createFileApi(API, () => Promise.resolve('user-token'));

  it('sends a file with its type and the token, and knows one already stored', async () => {
    const fetch = stubFetch(
      answer(200, { stored: true }),
      answer(409, { error: { code: 'file_exists', message: 'Ce fichier est déjà stocké.' } }),
    );
    const pdf = new Blob(['%PDF'], { type: 'application/pdf' });
    expect(await files.put(FILE, pdf, null)).toBe('stored');
    expect(await files.put(FILE, new Blob(['%PDF']), 'application/pdf')).toBe('exists');

    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(`${API}/files/upload?id=${FILE}`);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      'Content-Type': 'application/pdf',
      Authorization: 'Bearer user-token',
    });
    expect(init?.body).toBe(pdf);
    // A ZIP's Blob has no type: the one given goes with it.
    expect((fetch.mock.calls[1]?.[1]?.headers as Record<string, string>)['Content-Type']).toBe(
      'application/pdf',
    );
  });

  it('reads a file, asks links in groups, cleans up and moves', async () => {
    const ids = Array.from({ length: 201 }, (_, index) => `id-${index}`);
    const fetch = stubFetch(
      new Response('contenu', { headers: { 'Content-Type': 'text/plain' } }),
      answer(200, { urls: { 'id-0': 'https://link/0' } }),
      answer(200, { urls: { 'id-200': 'https://link/200' } }),
      answer(200, { removed: 2 }),
      answer(200, { moved: 5, left: true }),
    );
    expect(await (await files.read(FILE)).text()).toBe('contenu');
    expect(fetch.mock.calls[0]?.[0]).toBe(`${API}/files/content?id=${FILE}`);

    expect(await files.urls(ids.map((id) => ({ id })))).toEqual({
      'id-0': 'https://link/0',
      'id-200': 'https://link/200',
    });
    const first = JSON.parse(fetch.mock.calls[1]?.[1]?.body as string) as { files: unknown[] };
    expect(first.files).toHaveLength(200);

    expect(await files.cleanUp()).toBe(2);
    expect(await files.move()).toEqual({ moved: 5, left: true });
    expect(fetch.mock.calls[4]?.[0]).toBe(`${API}/files/move`);
  });

  it('says what failed: missing, refused, no network, signed out', async () => {
    stubFetch(
      answer(404, { error: { code: 'not_found', message: 'Fichier introuvable.' } }),
      answer(413, { error: { code: 'too_large', message: 'Ce fichier dépasse 50 Mo.' } }),
      new TypeError('Failed to fetch'),
      answer(503, { error: { code: 'files_unavailable', message: 'Pas configuré.' } }),
      answer(409, { error: { code: 'file_exists', message: 'Déjà là.' } }),
    );
    expect(await codeOf(files.read(FILE))).toBe('not_found');
    expect(await codeOf(files.put(FILE, new Blob(['x']), 'application/pdf'))).toBe('file_refused');
    expect(await codeOf(files.cleanUp())).toBe('network');
    expect(await codeOf(files.move())).toBe('unknown');
    // Only a file sent may already be stored.
    expect(await codeOf(files.read(FILE))).toBe('unknown');

    const signedOut = createFileApi(API, () => Promise.resolve(null));
    expect(await codeOf(signedOut.read(FILE))).toBe('unknown');
  });
});

describe('moving the old files at opening', () => {
  /** The repo with a Worker whose moves answer in turn; the base is never read. */
  function repoMoving(...rounds: { moved: number; left: boolean }[]) {
    const move = vi.fn(() => Promise.resolve(rounds.shift() ?? { moved: 0, left: false }));
    const files = { move } as unknown as FileApi;
    return {
      repo: createSupabaseRepo({} as Parameters<typeof createSupabaseRepo>[0], files),
      move,
    };
  }

  it('moves until nothing waits', async () => {
    const { repo, move } = repoMoving(
      { moved: 5, left: true },
      { moved: 5, left: true },
      { moved: 2, left: false },
    );
    expect(await repo.moveFiles()).toBe(12);
    expect(move).toHaveBeenCalledTimes(3);
  });

  it('stops after a round that moved nothing, and after 20 rounds', async () => {
    const stuck = repoMoving({ moved: 0, left: true }, { moved: 5, left: true });
    expect(await stuck.repo.moveFiles()).toBe(0);
    expect(stuck.move).toHaveBeenCalledTimes(1);

    const many = repoMoving(...Array.from({ length: 30 }, () => ({ moved: 5, left: true })));
    expect(await many.repo.moveFiles()).toBe(100);
    expect(many.move).toHaveBeenCalledTimes(20);
  });
});
