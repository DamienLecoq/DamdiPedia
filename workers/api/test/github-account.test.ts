import type { ApiConfig } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { handleRequest, type Deps } from '../src/app';
import type { Env } from '../src/env';
import { readerFor } from '../src/github/account';
import { createGithubReader, readRepoFile } from '../src/github/repos';
import { decryptToken, encryptToken, TokenKeyError } from '../src/github/token';
import { DAMDIPEDIA_REPO, fakeRepos, fakeStore, sequentialIds } from './fixtures';

/** The users' GitHub tokens (step 10): kept encrypted, read by the Worker only. */

const APP_ORIGIN = 'https://damdipedia-web.example.workers.dev';
/** 32 bytes in base64, as `openssl rand -base64 32` gives them. */
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
const OTHER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));
const TOKEN = 'github_pat_11ABCDEFG0123456789';

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    SUPABASE_URL: 'https://abcd.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
    ALLOWED_ORIGINS: APP_ORIGIN,
    GEMINI_MODEL: 'gemini-test',
    GEMINI_API_KEY: 'gemini-key',
    REPO_TOKEN_KEY: KEY,
    AI_RATE_LIMITER: { limit: vi.fn(() => Promise.resolve({ success: true })) },
    MCP_RATE_LIMITER: { limit: vi.fn(() => Promise.resolve({ success: true })) },
    ...overrides,
  };
}

const CONFIG = {
  SUPABASE_URL: 'https://abcd.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
  ALLOWED_ORIGINS: [APP_ORIGIN],
  GEMINI_API_KEY: 'gemini-key',
  GEMINI_MODEL: 'gemini-test',
  REPO_TOKEN_KEY: KEY,
} satisfies ApiConfig;

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function makeDeps(store: ReturnType<typeof fakeStore>, github: Deps['github']): Deps {
  return {
    verifyToken: vi.fn((token: string) =>
      Promise.resolve(token === 'valid-token' ? { id: 'user-a' } : null),
    ),
    verifyMcpToken: vi.fn(() => Promise.resolve(null)),
    createAi: () => {
      throw new Error('no AI here');
    },
    createStore: vi.fn(() => store),
    newId: sequentialIds(),
    repos: fakeRepos(),
    github,
    readPlaylist: vi.fn(() => Promise.resolve(null)),
    readVideos: vi.fn(() => Promise.resolve([])),
  };
}

function post(path: string, body: unknown): Request {
  return new Request(`https://api.example.workers.dev${path}`, {
    method: 'POST',
    headers: {
      Origin: APP_ORIGIN,
      Authorization: 'Bearer valid-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

async function storedAccount() {
  return {
    login: 'damien',
    token_cipher: await encryptToken(TOKEN, KEY, 'user-a'),
    expires_at: null,
  };
}

describe('the encrypted token', () => {
  it('opens only with the key, for the account it was sealed for', async () => {
    const sealed = await encryptToken(TOKEN, KEY, 'user-a');
    expect(sealed).not.toContain(TOKEN);
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(await decryptToken(sealed, KEY, 'user-a')).toBe(TOKEN);
    expect(await decryptToken(sealed, KEY, 'user-b')).toBeNull();
    expect(await decryptToken(sealed, OTHER_KEY, 'user-a')).toBeNull();
    expect(await decryptToken('v1:abc', KEY, 'user-a')).toBeNull();
    // A new nonce each time.
    expect(await encryptToken(TOKEN, KEY, 'user-a')).not.toBe(sealed);
  });

  it('refuses a key that is not 32 bytes', async () => {
    await expect(encryptToken(TOKEN, btoa('short'), 'user-a')).rejects.toBeInstanceOf(
      TokenKeyError,
    );
  });
});

describe('POST /github/token', () => {
  it('asks GitHub whose token it is, then keeps it encrypted', async () => {
    const store = fakeStore();
    const github = vi.fn<Deps['github']>(() =>
      Promise.resolve(
        json({ login: 'damien' }, 200, {
          'github-authentication-token-expiration': '2027-12-28 10:00:00 UTC',
        }),
      ),
    );
    const response = await handleRequest(
      post('/github/token', { token: ` ${TOKEN} ` }),
      makeEnv(),
      makeDeps(store, github),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      login: 'damien',
      expires_at: '2027-12-28T10:00:00.000Z',
    });
    const [url, init] = github.mock.calls[0] ?? [];
    expect(url).toBe('https://api.github.com/user');
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${TOKEN}`);
    expect(new Headers(init?.headers).get('User-Agent')).toBe('DamdiPedia');
    const saved = store.saveGithubAccount.mock.calls[0]?.[0];
    expect(saved).toMatchObject({ login: 'damien', expires_at: '2027-12-28T10:00:00.000Z' });
    expect(saved?.token_cipher).not.toContain(TOKEN);
    expect(await decryptToken(saved?.token_cipher ?? '', KEY, 'user-a')).toBe(TOKEN);
  });

  it('keeps nothing when GitHub refuses the token', async () => {
    const store = fakeStore();
    const response = await handleRequest(
      post('/github/token', { token: TOKEN }),
      makeEnv(),
      makeDeps(store, () => Promise.resolve(json({ message: 'Bad credentials' }, 401))),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'github_token_rejected' } });
    expect(store.saveGithubAccount).not.toHaveBeenCalled();
  });

  it('says when the Worker has no key, without asking GitHub', async () => {
    const github = vi.fn<Deps['github']>();
    const response = await handleRequest(
      post('/github/token', { token: TOKEN }),
      makeEnv({ REPO_TOKEN_KEY: undefined }),
      makeDeps(fakeStore(), github),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: 'github_unavailable' } });
    expect(github).not.toHaveBeenCalled();
  });

  it('refuses what is not a token', async () => {
    const response = await handleRequest(
      post('/github/token', { token: 'deux mots' }),
      makeEnv(),
      makeDeps(fakeStore(), vi.fn<Deps['github']>()),
    );
    expect(response.status).toBe(400);
  });
});

describe('POST /github/repo', () => {
  it('reads a private repo with the user’s token', async () => {
    const store = fakeStore({ github: await storedAccount() });
    const github = vi.fn<Deps['github']>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === 'https://api.github.com/repos/damien/jeu-ue5') {
        return Promise.resolve(
          json({ full_name: 'damien/jeu-ue5', default_branch: 'main', private: true }),
        );
      }
      return Promise.resolve(json({}, 404));
    });
    const response = await handleRequest(
      post('/github/repo', { ref: 'damien/jeu-ue5' }),
      makeEnv(),
      makeDeps(store, github),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'ok',
      full_name: 'damien/jeu-ue5',
      private: true,
    });
    for (const [, init] of github.mock.calls) {
      expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${TOKEN}`);
    }
  });

  it('says the token no longer works: removed, refused, or sealed with another key', async () => {
    const refused = await handleRequest(
      post('/github/repo', { ref: 'damien/jeu-ue5' }),
      makeEnv(),
      makeDeps(fakeStore({ github: await storedAccount() }), () => Promise.resolve(json({}, 401))),
    );
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: 'github_token_rejected' } });

    const github = vi.fn<Deps['github']>();
    for (const [store, env] of [
      [fakeStore(), makeEnv()],
      [fakeStore({ github: await storedAccount() }), makeEnv({ REPO_TOKEN_KEY: OTHER_KEY })],
    ] as const) {
      const response = await handleRequest(
        post('/github/repo', { ref: 'damien/jeu-ue5' }),
        env,
        makeDeps(store, github),
      );
      expect(response.status).toBe(409);
    }
    expect(github).not.toHaveBeenCalled();
  });

  it('refuses what is not "owner/name"', async () => {
    const response = await handleRequest(
      post('/github/repo', { ref: '../etc/passwd' }),
      makeEnv(),
      makeDeps(fakeStore(), vi.fn<Deps['github']>()),
    );
    expect(response.status).toBe(400);
  });
});

describe('files of a repo, read with the token', () => {
  it('asks GitHub’s API with the token, and falls back to the public file', async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(new Response('int main() {}')));
    const reader = createGithubReader(fetcher);
    expect(await reader.fetchFile('damien/jeu-ue5', 'Source/main.cpp', 'tok')).toEqual({
      status: 'ok',
      text: 'int main() {}',
      truncated: false,
    });
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe('https://api.github.com/repos/damien/jeu-ue5/contents/Source/main.cpp');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer tok');
    expect(new Headers(init?.headers).get('Accept')).toBe('application/vnd.github.raw+json');

    // GitHub refuses the token: a public repo is still read, a private one is not.
    const refusedThen = (raw: Response) =>
      createGithubReader(
        vi
          .fn<typeof fetch>()
          .mockResolvedValueOnce(new Response('', { status: 401 }))
          .mockResolvedValueOnce(raw),
      );
    expect(await refusedThen(new Response('public')).fetchFile('o/r', 'a.ts', 'tok')).toEqual({
      status: 'ok',
      text: 'public',
      truncated: false,
    });
    expect(
      await refusedThen(new Response('', { status: 404 })).fetchFile('o/r', 'a.ts', 'tok'),
    ).toEqual({ status: 'token_rejected' });
  });

  it('gives the user’s token to the reader of the Memory and Claude, read once', async () => {
    const store = fakeStore({ github: await storedAccount() });
    const repos = fakeRepos();
    const reader = readerFor(repos, store, CONFIG, 'user-a');
    await reader.fetchFile('damien/jeu-ue5', 'README.md');
    await reader.fetchFile('damien/jeu-ue5', 'Source/main.cpp');
    expect(repos.fetchFile).toHaveBeenCalledWith('damien/jeu-ue5', 'README.md', TOKEN);
    expect(store.getGithubAccount).toHaveBeenCalledTimes(1);

    const withoutKey = fakeRepos();
    await readerFor(
      withoutKey,
      store,
      { ...CONFIG, REPO_TOKEN_KEY: undefined },
      'user-a',
    ).fetchFile('o/r', 'a');
    expect(withoutKey.fetchFile).toHaveBeenCalledWith('o/r', 'a', null);
  });

  it('tells the AI why a private repo no longer reads', async () => {
    const store = fakeStore({ repos: [{ ...DAMDIPEDIA_REPO, private: true }] });
    const answer = (status: 'not_found' | 'token_rejected') =>
      readRepoFile(
        store,
        { fetchFile: () => Promise.resolve({ status }) },
        'DamienLecoq/DamdiPedia',
        'src/main.ts',
        1000,
      );
    expect(await answer('token_rejected')).toEqual({
      ok: false,
      error: expect.stringContaining('GitHub n’accepte plus le jeton') as unknown,
    });
    expect(await answer('not_found')).toEqual({
      ok: false,
      error: expect.stringContaining('est privé') as unknown,
    });
  });
});
