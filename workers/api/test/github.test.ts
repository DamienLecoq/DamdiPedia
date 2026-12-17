import { describe, expect, it, vi } from 'vitest';
import { createGithubReader } from '../src/github/repos';

describe('reading a file of a repo', () => {
  it('asks raw.githubusercontent.com for the default branch', async () => {
    const fetcher = vi.fn(() => Promise.resolve(new Response('const a = 1;')));
    const reader = createGithubReader(fetcher);
    expect(await reader.fetchFile('Owner/Repo', 'src/my file.ts')).toEqual({
      status: 'ok',
      text: 'const a = 1;',
      truncated: false,
    });
    expect(fetcher).toHaveBeenCalledWith(
      'https://raw.githubusercontent.com/Owner/Repo/HEAD/src/my%20file.ts',
      expect.anything(),
    );
  });

  it('says when a file is missing, binary, too long or GitHub does not answer', async () => {
    const answer = (response: Response | Error) =>
      createGithubReader(() =>
        response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
      );
    expect(await answer(new Response('', { status: 404 })).fetchFile('o/r', 'x')).toEqual({
      status: 'not_found',
    });
    expect(
      await answer(new Response(new Uint8Array([137, 80, 0, 1]))).fetchFile('o/r', 'x'),
    ).toEqual({ status: 'binary' });
    const long = await answer(new Response('a'.repeat(250_000))).fetchFile('o/r', 'x');
    expect(long).toMatchObject({ status: 'ok', truncated: true });
    expect(long.status === 'ok' && long.text.length).toBe(200_000);
    expect(await answer(new Error('offline')).fetchFile('o/r', 'x')).toEqual({
      status: 'unavailable',
    });
  });
});
