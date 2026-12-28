import { z } from 'zod';
import { REPO_README_CHARS, REPO_TREE_PATHS, type GithubPreview } from './links';

/**
 * Reading a GitHub repo (spec 8.8): its details, main languages, tree and README. The browser reads
 * public repos without a token; the Worker reads with the user's token (step 10), private repos
 * too. Without a token, GitHub allows 60 calls an hour per address; with one, 5 000.
 */

export type GithubReadFailure = 'limited' | 'unavailable' | 'token_rejected';

export type GithubRead =
  { ok: true; preview: GithubPreview } | { ok: false; reason: GithubReadFailure; detail?: string };

/** What is used of an answer of fetch: the browser's, the Worker's, or a test's. */
export interface GithubResponse {
  status: number;
  ok: boolean;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
}

export type GithubFetch = (
  url: string,
  init?: { headers?: Record<string, string> },
) => Promise<GithubResponse>;

/** The global fetch, read at call time: tests stub it. This package has no DOM types. */
function globalFetch(): GithubFetch {
  return (globalThis as unknown as { fetch: GithubFetch }).fetch;
}

export interface GithubReadOptions {
  /** By default, the global fetch. */
  fetch?: GithubFetch;
  /** The user's token (step 10): private repos, and a higher limit. */
  token?: string | null;
  /** GitHub refuses calls without one; a browser sends its own. */
  userAgent?: string;
}

const GITHUB_API = 'https://api.github.com';
const REPOS = `${GITHUB_API}/repos/`;

/** Languages kept: the main ones are enough to recognise a repo. */
const LANGUAGES = 3;

/** An address of the token form of GitHub, filled in for DamdiPedia: reading contents only. */
export const GITHUB_TOKEN_FORM =
  'https://github.com/settings/personal-access-tokens/new?name=DamdiPedia&description=Lecture%20des%20repos%20par%20DamdiPedia%20(README%2C%20fichiers)&expires_in=366&contents=read';
/** Where the user's tokens are listed on GitHub, to delete one. */
export const GITHUB_TOKENS_PAGE = 'https://github.com/settings/personal-access-tokens';

/** The longest token accepted: GitHub's are far shorter. */
export const GITHUB_TOKEN_MAX = 255;

export const githubTokenRequestSchema = z.object({
  token: z
    .string()
    .trim()
    .min(1)
    .max(GITHUB_TOKEN_MAX)
    .regex(/^[\w-]+$/),
});
export type GithubTokenRequest = z.infer<typeof githubTokenRequestSchema>;

export const githubAccountSchema = z.object({
  login: z.string(),
  /** When the token stops working, as an ISO date; null when it does not expire. */
  expires_at: z.string().nullable(),
});
export type GithubAccount = z.infer<typeof githubAccountSchema>;

/** "owner/name", as `githubRepoRef` gives it. */
export const githubRepoRequestSchema = z.object({
  ref: z
    .string()
    .max(140)
    .regex(/^[a-z\d](?:[a-z\d-]{0,38})\/[\w.-]{1,100}$/i),
});
export type GithubRepoRequest = z.infer<typeof githubRepoRequestSchema>;

function headers(options: GithubReadOptions, accept = 'application/vnd.github+json') {
  return {
    Accept: accept,
    ...(options.token
      ? { Authorization: `Bearer ${options.token}`, 'X-GitHub-Api-Version': '2022-11-28' }
      : {}),
    ...(options.userAgent ? { 'User-Agent': options.userAgent } : {}),
  };
}

function isLimited(response: GithubResponse): boolean {
  return (
    response.status === 429 ||
    (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')
  );
}

async function call(
  options: GithubReadOptions,
  url: string,
  init?: { headers?: Record<string, string> },
): Promise<GithubResponse | null> {
  try {
    return await (options.fetch ?? globalFetch())(url, init);
  } catch {
    return null;
  }
}

/** A repo by "owner/name": its details, or why they could not be read. */
export async function readGithubRepo(
  ref: string,
  options: GithubReadOptions = {},
): Promise<GithubRead> {
  const response = await call(options, `${REPOS}${ref}`, { headers: headers(options) });
  if (!response) return { ok: false, reason: 'unavailable' };
  if (isLimited(response)) return { ok: false, reason: 'limited' };
  // A token expired, removed, or copied wrong.
  if (options.token && response.status === 401) return { ok: false, reason: 'token_rejected' };
  // A private repo answers 404 without a token, or with one that cannot see it.
  if (response.status === 404 || response.status === 451) {
    return { ok: true, preview: { status: 'not_found' } };
  }
  if (!response.ok)
    return { ok: false, reason: 'unavailable', detail: `GitHub ${response.status}` };
  const repo = (await response.json()) as Record<string, unknown>;

  // The share of each language; GitHub's main language alone if this second call fails.
  let languages: string[] = typeof repo.language === 'string' ? [repo.language] : [];
  const used = await call(options, `${REPOS}${ref}/languages`, { headers: headers(options) });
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
  const { tree, truncated } = await readTree(ref, branch, options);
  const readme = await readReadme(fullName, branch, tree, options);

  return {
    ok: true,
    preview: {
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
      ...(repo.private === true ? { private: true } : {}),
      readme,
      tree,
      tree_truncated: truncated,
    },
  };
}

/** The paths of the repo, folders ending with "/"; empty when GitHub does not give them. */
async function readTree(
  ref: string,
  branch: string,
  options: GithubReadOptions,
): Promise<{ tree: string[]; truncated: boolean }> {
  const response = await call(
    options,
    `${REPOS}${ref}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    { headers: headers(options) },
  );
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

/**
 * The README at the root. Without a token, from raw.githubusercontent.com (not counted by GitHub's
 * API limit); with one, from the API, which reads private repos.
 */
async function readReadme(
  fullName: string,
  branch: string,
  tree: string[],
  options: GithubReadOptions,
): Promise<string | null> {
  const candidates = tree.filter((path) => /^readme(\.[a-z]+)?$/i.test(path));
  const path = candidates.find((candidate) => /\.md$/i.test(candidate)) ?? candidates[0] ?? null;
  if (!path) return null;
  const response = options.token
    ? await call(
        options,
        `${REPOS}${fullName}/contents/${encodeURIComponent(path)}?ref=${encodeURIComponent(branch)}`,
        { headers: headers(options, 'application/vnd.github.raw+json') },
      )
    : await call(
        options,
        `https://raw.githubusercontent.com/${fullName}/${encodeURIComponent(branch)}/${path}`,
        options.userAgent ? { headers: { 'User-Agent': options.userAgent } } : undefined,
      );
  if (!response?.ok) return null;
  return (await response.text()).replace(/\0/g, '').slice(0, REPO_README_CHARS);
}

/**
 * When a token stops working, from GitHub's header ("2027-12-28 10:00:00 UTC", or with an offset
 * such as "+0100"); null when it does not expire or the header is not understood.
 */
export function githubTokenExpiry(header: string | null): string | null {
  if (!header) return null;
  const match =
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)\s*(UTC|Z|[+-]\d{2}:?\d{2})?$/.exec(
      header.trim(),
    );
  if (!match) return null;
  const zone = !match[3] || match[3] === 'UTC' || match[3] === 'Z' ? 'Z' : match[3];
  const offset = zone === 'Z' ? zone : `${zone.slice(0, 3)}:${zone.slice(-2)}`;
  const time = Date.parse(`${match[1]}T${match[2]}${offset}`);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

export type GithubTokenCheck =
  { ok: true; account: GithubAccount } | { ok: false; reason: GithubReadFailure };

/** Asks GitHub whose token this is, and until when it works. */
export async function checkGithubToken(
  token: string,
  options: Omit<GithubReadOptions, 'token'> = {},
): Promise<GithubTokenCheck> {
  const response = await call(options, `${GITHUB_API}/user`, {
    headers: headers({ ...options, token }),
  });
  if (!response) return { ok: false, reason: 'unavailable' };
  if (response.status === 401) return { ok: false, reason: 'token_rejected' };
  if (isLimited(response)) return { ok: false, reason: 'limited' };
  if (!response.ok) return { ok: false, reason: 'unavailable' };
  const user = (await response.json().catch(() => null)) as { login?: unknown } | null;
  if (typeof user?.login !== 'string') return { ok: false, reason: 'unavailable' };
  return {
    ok: true,
    account: {
      login: user.login,
      expires_at: githubTokenExpiry(response.headers.get('github-authentication-token-expiration')),
    },
  };
}
