import { readGithubRepo, type GithubPreview, type YoutubePreview } from '@damdipedia/shared';

/**
 * Details of a link, read by the browser itself (spec 8.8): YouTube's oEmbed and GitHub's API
 * accept calls from any site and need no key. GitHub allows 60 calls an hour without an account.
 * With the user's GitHub token (step 10), the Worker reads repos instead.
 */

export class LinkFetchError extends Error {
  readonly code: 'limited' | 'unavailable';

  constructor(code: 'limited' | 'unavailable', message: string = code) {
    super(message);
    this.name = 'LinkFetchError';
    this.code = code;
  }
}

async function call(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    throw new LinkFetchError('unavailable', error instanceof Error ? error.message : String(error));
  }
}

export async function fetchYoutubePreview(videoId: string): Promise<YoutubePreview> {
  const video = `https://www.youtube.com/watch?v=${videoId}`;
  const response = await call(
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(video)}`,
  );
  // 401: private, or not to be shown on other sites; 400 and 404: no such video.
  if ([400, 401, 403, 404].includes(response.status)) return { status: 'not_found' };
  if (response.status === 429) throw new LinkFetchError('limited');
  if (!response.ok) throw new LinkFetchError('unavailable', `YouTube ${response.status}`);
  const body = (await response.json()) as { title?: unknown; author_name?: unknown };
  return {
    status: 'ok',
    title: typeof body.title === 'string' ? body.title : '',
    channel: typeof body.author_name === 'string' ? body.author_name : null,
  };
}

/** A public repo, read without a token (step 10: with one, the Worker reads it). */
export async function fetchGithubPreview(ref: string): Promise<GithubPreview> {
  const read = await readGithubRepo(ref);
  if (read.ok) return read.preview;
  throw new LinkFetchError(read.reason === 'limited' ? 'limited' : 'unavailable', read.detail);
}
