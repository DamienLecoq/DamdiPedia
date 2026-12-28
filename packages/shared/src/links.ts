import { z } from 'zod';

/**
 * Links to a YouTube video or a GitHub repo (spec 8.8): what they point to, and the details the app
 * reads from YouTube and GitHub and keeps (`link_previews`).
 */

export const PREVIEW_KINDS = ['youtube', 'github_repo'] as const;
export type PreviewKind = (typeof PREVIEW_KINDS)[number];

const YOUTUBE_ID =
  /^(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/i;

/** The id of a YouTube video, from any of its links; null for another link. */
export function youtubeVideoId(url: string): string | null {
  return YOUTUBE_ID.exec(url.trim())?.[1] ?? null;
}

const YOUTUBE_IN_TEXT =
  /(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?(?:[^\s]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)[\w-]{11}(?![\w-])/gi;

/**
 * The YouTube videos an entry holds, each once, in order: in its field values (a link field), then
 * in its document (a link, or an address written in the text).
 */
export function youtubeVideosIn(values: readonly unknown[], doc: unknown): string[] {
  const ids = new Set<string>();
  const add = (text: string) => {
    for (const match of text.matchAll(YOUTUBE_IN_TEXT)) {
      const id = youtubeVideoId(match[0]);
      if (id) ids.add(id);
    }
  };
  for (const value of values) if (typeof value === 'string') add(value);
  const visit = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) return;
    const { text, marks, content } = node as { text?: unknown; marks?: unknown; content?: unknown };
    if (typeof text === 'string') add(text);
    if (Array.isArray(marks)) {
      for (const mark of marks as Array<{ attrs?: { href?: unknown } }>) {
        if (typeof mark?.attrs?.href === 'string') add(mark.attrs.href);
      }
    }
    if (Array.isArray(content)) content.forEach(visit);
  };
  visit(doc);
  return [...ids];
}

/** The thumbnail YouTube gives every video. */
export function youtubeThumbnail(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

/** First parts of github.com paths that are not a user or an organisation. */
const GITHUB_RESERVED = new Set([
  'about',
  'apps',
  'collections',
  'enterprise',
  'events',
  'explore',
  'features',
  'issues',
  'login',
  'marketplace',
  'new',
  'notifications',
  'orgs',
  'pricing',
  'pulls',
  'search',
  'settings',
  'sponsors',
  'topics',
  'trending',
]);

const GITHUB_REPO =
  /^(?:https?:\/\/)?(?:www\.)?github\.com\/([a-z\d](?:[a-z\d-]{0,38}))\/([\w.-]{1,100})(?:[/?#]|$)/i;

/** "owner/repo" in lower case, from a link to a repo or to a page in it; null otherwise. */
export function githubRepoRef(url: string): string | null {
  const match = GITHUB_REPO.exec(url.trim());
  if (!match?.[1] || !match[2]) return null;
  const owner = match[1].toLowerCase();
  const repo = match[2].replace(/\.git$/i, '').toLowerCase();
  if (GITHUB_RESERVED.has(owner) || repo === '' || repo === '.' || repo === '..') return null;
  return `${owner}/${repo}`;
}

/** What a link of this kind points to, as `link_previews.ref` keeps it; null if it is not one. */
export function previewRef(kind: PreviewKind, url: string): string | null {
  return kind === 'youtube' ? youtubeVideoId(url) : githubRepoRef(url);
}

export const youtubePreviewSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ok'),
    title: z.string(),
    channel: z.string().nullable(),
  }),
  /** Deleted, private, or never existed. */
  z.object({ status: z.literal('not_found') }),
]);
export type YoutubePreview = z.infer<typeof youtubePreviewSchema>;

export const githubPreviewSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ok'),
    /** "Owner/Repo", as GitHub writes it. */
    full_name: z.string(),
    description: z.string().nullable(),
    stars: z.number().int().nonnegative(),
    /** The main languages, the most used first. */
    languages: z.array(z.string()),
    topics: z.array(z.string()),
    /** The last push, as an ISO date. */
    pushed_at: z.string().nullable(),
    archived: z.boolean(),
    /** Read with the user's token (step 10): only that token sees it. */
    private: z.boolean().optional(),
    /**
     * Read for the AI (spec 8.8, step 4 lot 3): the README, cut at REPO_README_CHARS, and the
     * paths of the files, folders ending with "/", REPO_TREE_PATHS at most. Missing in details
     * kept before: they are then read again.
     */
    readme: z.string().nullable().optional(),
    tree: z.array(z.string()).optional(),
    /** The tree has more paths than kept. */
    tree_truncated: z.boolean().optional(),
  }),
  /** Not found: deleted, renamed away, or private and not seen by the user's token (step 10). */
  z.object({ status: z.literal('not_found') }),
]);
export type GithubPreview = z.infer<typeof githubPreviewSchema>;

export type LinkPreview =
  | { kind: 'youtube'; ref: string; data: YoutubePreview; fetched_at: string }
  | { kind: 'github_repo'; ref: string; data: GithubPreview; fetched_at: string };

/** Reads a stored row; null when its data no longer fits (it is then read again). */
export function readLinkPreview(row: {
  kind: string;
  ref: string;
  data: unknown;
  fetched_at: string;
}): LinkPreview | null {
  if (row.kind === 'youtube') {
    const data = youtubePreviewSchema.safeParse(row.data);
    return data.success
      ? { kind: 'youtube', ref: row.ref, data: data.data, fetched_at: row.fetched_at }
      : null;
  }
  if (row.kind === 'github_repo') {
    const data = githubPreviewSchema.safeParse(row.data);
    return data.success
      ? { kind: 'github_repo', ref: row.ref, data: data.data, fetched_at: row.fetched_at }
      : null;
  }
  return null;
}

/** What is kept of a repo's README and tree, for the AI. */
export const REPO_README_CHARS = 30_000;
export const REPO_TREE_PATHS = 2_000;

/** Details older than this are read again when the link is shown: a repo changes. */
export const PREVIEW_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
