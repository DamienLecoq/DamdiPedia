import {
  REPO_README_CHARS,
  REPO_TREE_PATHS,
  type GithubPreview,
  type YoutubePreview,
} from '@damdipedia/shared';

/**
 * Details of a link, read by the browser itself (spec 8.8): YouTube's oEmbed and GitHub's API
 * accept calls from any site and need no key. GitHub allows 60 calls an hour without an account.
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

const GITHUB = 'https://api.github.com/repos/';
const GITHUB_HEADERS = { Accept: 'application/vnd.github+json' };

/** Languages kept: the main ones are enough to recognise a repo. */
const LANGUAGES = 3;

function isLimited(response: Response): boolean {
  return (
    response.status === 429 ||
    (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')
  );
}

export async function fetchGithubPreview(ref: string): Promise<GithubPreview> {
  const response = await call(`${GITHUB}${ref}`, { headers: GITHUB_HEADERS });
  if (isLimited(response)) throw new LinkFetchError('limited');
  // A private repo answers 404 too: private repos come later (spec 15).
  if (response.status === 404 || response.status === 451) return { status: 'not_found' };
  if (!response.ok) throw new LinkFetchError('unavailable', `GitHub ${response.status}`);
  const repo = (await response.json()) as Record<string, unknown>;

  // The share of each language; GitHub's main language alone if this second call fails.
  let languages: string[] = typeof repo.language === 'string' ? [repo.language] : [];
  const used = await call(`${GITHUB}${ref}/languages`, { headers: GITHUB_HEADERS }).catch(
    () => null,
  );
  if (used?.ok) {
    const bytes = (await used.json()) as Record<string, unknown>;
    languages = Object.entries(bytes)
      .filter((entry): entry is [string, number] => typeof entry[1] === 'number')
      .sort((a, b) => b[1] - a[1])
      .slice(0, LANGUAGES)
      .map(([name]) => name);
  }

  const fullName = typeof repo.full_name === 'string' ? repo.full_name : ref;
  const branch = typeof repo.default_branch === 'string' ? repo.default_branch : 'HEAD';
  const { tree, truncated } = await fetchTree(ref, branch);
  const readme = await fetchReadme(fullName, branch, tree);

  return {
    status: 'ok',
    full_name: fullName,
    description: typeof repo.description === 'string' ? repo.description : null,
    stars: typeof repo.stargazers_count === 'number' ? repo.stargazers_count : 0,
    languages,
    topics: Array.isArray(repo.topics)
      ? repo.topics.filter((topic): topic is string => typeof topic === 'string')
      : [],
    pushed_at: typeof repo.pushed_at === 'string' ? repo.pushed_at : null,
    archived: repo.archived === true,
    readme,
    tree,
    tree_truncated: truncated,
  };
}

/** The paths of the repo, folders ending with "/"; empty when GitHub does not give them. */
async function fetchTree(
  ref: string,
  branch: string,
): Promise<{ tree: string[]; truncated: boolean }> {
  const response = await call(
    `${GITHUB}${ref}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    { headers: GITHUB_HEADERS },
  ).catch(() => null);
  if (!response?.ok) return { tree: [], truncated: false };
  const body = (await response.json()) as { tree?: unknown; truncated?: unknown };
  const paths = Array.isArray(body.tree)
    ? body.tree.flatMap((item: unknown) => {
        const node = item as { path?: unknown; type?: unknown };
        if (typeof node.path !== 'string') return [];
        return [node.type === 'tree' ? `${node.path}/` : node.path];
      })
    : [];
  return {
    tree: paths.slice(0, REPO_TREE_PATHS),
    truncated: body.truncated === true || paths.length > REPO_TREE_PATHS,
  };
}

/** The README at the root, from raw.githubusercontent.com (not counted by GitHub's API limit). */
async function fetchReadme(
  fullName: string,
  branch: string,
  tree: string[],
): Promise<string | null> {
  const candidates = tree.filter((path) => /^readme(\.[a-z]+)?$/i.test(path));
  const path = candidates.find((candidate) => /\.md$/i.test(candidate)) ?? candidates[0] ?? null;
  if (!path) return null;
  const response = await call(
    `https://raw.githubusercontent.com/${fullName}/${encodeURIComponent(branch)}/${path}`,
  ).catch(() => null);
  if (!response?.ok) return null;
  return (await response.text()).replace(/\0/g, '').slice(0, REPO_README_CHARS);
}
