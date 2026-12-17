import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchGithubPreview } from '../src/links/fetch';

const API = 'https://api.github.com/repos/DamienLecoq/DamdiPedia';

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
}

afterEach(() => vi.unstubAllGlobals());

describe('the details of a GitHub repo (spec 8.8)', () => {
  it('keeps its tree and its README, for the Memory and Claude', async () => {
    const fetch = vi.fn((url: string) => {
      if (url === API)
        return Promise.resolve(
          json({
            full_name: 'DamienLecoq/DamdiPedia',
            default_branch: 'main',
            language: 'TypeScript',
          }),
        );
      if (url === `${API}/languages`) return Promise.resolve(json({ TypeScript: 9, CSS: 1 }));
      if (url === `${API}/git/trees/main?recursive=1`)
        return Promise.resolve(
          json({
            truncated: false,
            tree: [
              { path: 'README.md', type: 'blob' },
              { path: 'src', type: 'tree' },
              { path: 'src/main.ts', type: 'blob' },
            ],
          }),
        );
      if (url === 'https://raw.githubusercontent.com/DamienLecoq/DamdiPedia/main/README.md')
        return Promise.resolve(new Response('# DamdiPedia\nUn journal de bord.'));
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.stubGlobal('fetch', fetch);

    expect(await fetchGithubPreview('DamienLecoq/DamdiPedia')).toMatchObject({
      status: 'ok',
      languages: ['TypeScript', 'CSS'],
      tree: ['README.md', 'src/', 'src/main.ts'],
      tree_truncated: false,
      readme: '# DamdiPedia\nUn journal de bord.',
    });
  });

  it('still gives the repo when its tree cannot be read', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          url === API
            ? json({ full_name: 'DamienLecoq/DamdiPedia', default_branch: 'main' })
            : new Response(null, { status: 500 }),
        ),
      ),
    );
    expect(await fetchGithubPreview('DamienLecoq/DamdiPedia')).toMatchObject({
      status: 'ok',
      tree: [],
      readme: null,
    });
  });
});
