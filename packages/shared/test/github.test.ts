import { describe, expect, it, vi } from 'vitest';
import {
  checkGithubToken,
  GITHUB_TOKEN_FORM,
  githubTokenExpiry,
  readGithubRepo,
  type GithubFetch,
  type GithubResponse,
} from '../src/github';

const API = 'https://api.github.com/repos/damien/jeu-ue5';

interface Init {
  status?: number;
  headers?: Record<string, string>;
}

/** An answer of fetch, as the reader uses it (this package has no DOM types). */
function answer(body: string, init: Init = {}): GithubResponse {
  const status = init.status ?? 200;
  const headers = new Map(
    Object.entries(init.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value]),
  );
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name) => headers.get(name.toLowerCase()) ?? null },
    json: () => Promise.resolve(JSON.parse(body) as unknown),
    text: () => Promise.resolve(body),
  };
}

function json(body: unknown, init: Init = {}): GithubResponse {
  return answer(JSON.stringify(body), init);
}

/** GitHub, played by the test: the answer of each address, 404 otherwise. */
function github(answers: Record<string, () => GithubResponse>) {
  return vi.fn<GithubFetch>((url) =>
    Promise.resolve(answers[url]?.() ?? json({}, { status: 404 })),
  );
}

describe('a private repo read with the user’s token (step 10)', () => {
  it('sends the token, reads the README from the API, and says the repo is private', async () => {
    const fetch = github({
      [API]: () =>
        json({
          full_name: 'damien/jeu-ue5',
          default_branch: 'main',
          private: true,
          language: 'C++',
        }),
      [`${API}/languages`]: () => json({ 'C++': 90, Python: 10 }),
      [`${API}/git/trees/main?recursive=1`]: () =>
        json({
          tree: [
            { path: 'README.md', type: 'blob' },
            { path: 'Source', type: 'tree' },
          ],
        }),
      [`${API}/contents/README.md?ref=main`]: () => answer('# Mon jeu\nUn FPS sous UE5.'),
    });

    const read = await readGithubRepo('damien/jeu-ue5', { fetch, token: 'github_pat_x' });

    expect(read).toMatchObject({
      ok: true,
      preview: {
        status: 'ok',
        private: true,
        languages: ['C++', 'Python'],
        tree: ['README.md', 'Source/'],
        readme: '# Mon jeu\nUn FPS sous UE5.',
      },
    });
    for (const [, init] of fetch.mock.calls) {
      expect(init?.headers?.Authorization).toBe('Bearer github_pat_x');
    }
    expect(fetch.mock.calls.at(-1)?.[1]?.headers?.Accept).toBe('application/vnd.github.raw+json');
  });

  it('tells a refused token from a repo the token cannot see', async () => {
    const refused = github({ [API]: () => json({}, { status: 401 }) });
    expect(await readGithubRepo('damien/jeu-ue5', { fetch: refused, token: 't' })).toEqual({
      ok: false,
      reason: 'token_rejected',
    });
    const hidden = github({});
    expect(await readGithubRepo('damien/jeu-ue5', { fetch: hidden, token: 't' })).toEqual({
      ok: true,
      preview: { status: 'not_found' },
    });
  });

  it('reads a public repo without a token, its README from raw.githubusercontent.com', async () => {
    const fetch = github({
      [API]: () => json({ full_name: 'damien/jeu-ue5', default_branch: 'main' }),
      [`${API}/git/trees/main?recursive=1`]: () => json({ tree: [{ path: 'README.md' }] }),
      'https://raw.githubusercontent.com/damien/jeu-ue5/main/README.md': () => answer('Public'),
    });
    const read = await readGithubRepo('damien/jeu-ue5', { fetch });
    expect(read).toMatchObject({ ok: true, preview: { readme: 'Public' } });
    expect(read.ok && read.preview.status === 'ok' && read.preview.private).toBeUndefined();
    for (const [, init] of fetch.mock.calls) {
      expect(init?.headers?.Authorization).toBeUndefined();
    }
  });
});

describe('checking a token', () => {
  it('gives whose it is and until when it works', async () => {
    const fetch = github({
      'https://api.github.com/user': () =>
        json(
          { login: 'damien' },
          { headers: { 'github-authentication-token-expiration': '2027-12-28 10:00:00 UTC' } },
        ),
    });
    expect(await checkGithubToken('github_pat_x', { fetch })).toEqual({
      ok: true,
      account: { login: 'damien', expires_at: '2027-12-28T10:00:00.000Z' },
    });
  });

  it('says when GitHub refuses it or does not answer', async () => {
    const refused = github({ 'https://api.github.com/user': () => json({}, { status: 401 }) });
    expect(await checkGithubToken('x', { fetch: refused })).toEqual({
      ok: false,
      reason: 'token_rejected',
    });
    const down = vi.fn<GithubFetch>(() => Promise.reject(new Error('offline')));
    expect(await checkGithubToken('x', { fetch: down })).toEqual({
      ok: false,
      reason: 'unavailable',
    });
  });

  it('reads the expiry GitHub gives, with or without an offset', () => {
    expect(githubTokenExpiry('2027-12-28 10:00:00 +0100')).toBe('2027-12-28T09:00:00.000Z');
    expect(githubTokenExpiry('2027-12-28 10:00:00 UTC')).toBe('2027-12-28T10:00:00.000Z');
    expect(githubTokenExpiry(null)).toBeNull();
    expect(githubTokenExpiry('bientôt')).toBeNull();
  });

  it('opens GitHub’s form filled in to read contents only', () => {
    const [page, query = ''] = GITHUB_TOKEN_FORM.split('?');
    expect(page).toBe('https://github.com/settings/personal-access-tokens/new');
    const params = new Map(query.split('&').map((pair) => pair.split('=') as [string, string]));
    expect(params.get('name')).toBe('DamdiPedia');
    expect(params.get('contents')).toBe('read');
    expect([...params.keys()].sort()).toEqual(['contents', 'description', 'expires_in', 'name']);
  });
});
