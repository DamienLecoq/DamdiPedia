import type { LibrarianStore, StoredRepo } from '../librarian/store';

/**
 * Repos of the base (spec 8.8, step 4 lot 3): the app keeps each repo's details, README and tree
 * when it shows a « Repo GitHub » field. The AI reads them from the base; a file is read on demand.
 * Without the user's GitHub token, from raw.githubusercontent.com, which GitHub's API limit does
 * not count; with it (step 10), from GitHub's API, which reads private repos too. Only the repos of
 * the base can be read, and only paths of their tree when it is complete.
 */

export type RepoFile =
  | { status: 'ok'; text: string; truncated: boolean }
  | { status: 'not_found' }
  | { status: 'binary' }
  | { status: 'unavailable' }
  /** GitHub no longer accepts the user's token, and the file is not public. */
  | { status: 'token_rejected' };

export interface RepoReader {
  /** A file of a repo, on its default branch; with the user's token, private repos too. */
  fetchFile(fullName: string, path: string, token?: string | null): Promise<RepoFile>;
}

/** The longest file read: beyond, it is cut. */
const MAX_BYTES = 200_000;

export const GITHUB_USER_AGENT = 'DamdiPedia';

async function asFile(response: Response): Promise<RepoFile> {
  if (response.status === 404) return { status: 'not_found' };
  if (!response.ok) return { status: 'unavailable' };
  const bytes = new Uint8Array(await response.arrayBuffer());
  const head = bytes.subarray(0, MAX_BYTES);
  if (head.includes(0)) return { status: 'binary' };
  return {
    status: 'ok',
    text: new TextDecoder().decode(head),
    truncated: bytes.length > MAX_BYTES,
  };
}

export function createGithubReader(fetcher: typeof fetch = fetch): RepoReader {
  async function get(url: string, headers: Record<string, string>): Promise<Response | null> {
    try {
      return await fetcher(url, { headers: { 'User-Agent': GITHUB_USER_AGENT, ...headers } });
    } catch {
      return null;
    }
  }

  return {
    async fetchFile(fullName, path, token) {
      const encoded = path.split('/').map(encodeURIComponent).join('/');
      const raw = `https://raw.githubusercontent.com/${fullName}/HEAD/${encoded}`;
      if (!token) {
        const response = await get(raw, {});
        return response ? asFile(response) : { status: 'unavailable' };
      }
      const response = await get(`https://api.github.com/repos/${fullName}/contents/${encoded}`, {
        Accept: 'application/vnd.github.raw+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      });
      if (!response) return { status: 'unavailable' };
      if (response.status !== 401) return asFile(response);
      // The token no longer works: a public repo is still read without it.
      const open = await get(raw, {});
      if (!open) return { status: 'unavailable' };
      return open.status === 404 ? { status: 'token_rejected' } : asFile(open);
    },
  };
}

/** A reader that gives the user's token, read once, when a file is first asked for. */
export function withToken(reader: RepoReader, token: () => Promise<string | null>): RepoReader {
  let pending: Promise<string | null> | null = null;
  return {
    async fetchFile(fullName, path) {
      pending ??= token().catch(() => null);
      return reader.fetchFile(fullName, path, await pending);
    },
  };
}

function sameRef(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** The name of a repo, without its owner. */
function nameOf(fullName: string): string {
  return fullName.slice(fullName.indexOf('/') + 1);
}

/** At most this many repos of the base named when the one asked for is not found. */
const REPOS_NAMED = 30;

export type RepoLookup = { repo: StoredRepo } | { repo: null; error: string };

/**
 * A repo of the base, by "owner/name" (as a field holds it), by its address, or by its name alone
 * when a single repo of the base has it; otherwise an error the AI can read, naming the repos of
 * the base so it can ask for the right one.
 */
export async function findRepo(store: LibrarianStore, value: string): Promise<RepoLookup> {
  const wanted = value
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '');
  const repos = await store.listRepos();
  if (wanted.includes('/')) {
    const repo = repos.find((one) => sameRef(one.ref, wanted) || sameRef(one.full_name, wanted));
    if (repo) return { repo };
  } else if (wanted !== '') {
    const named = repos.filter(
      (one) => sameRef(nameOf(one.full_name), wanted) || sameRef(nameOf(one.ref), wanted),
    );
    const [only] = named;
    if (named.length === 1 && only) return { repo: only };
    if (named.length > 1) {
      return {
        repo: null,
        error: `Plusieurs repos s’appellent ${wanted} : ${named.map((one) => one.full_name).join(', ')}. Donne « propriétaire/nom ».`,
      };
    }
  }
  if (repos.length === 0) {
    return {
      repo: null,
      error: `Repo inconnu : ${value}. La base n’a encore aucun repo GitHub lisible (un lien vers un repo dans un champ d’une fiche).`,
    };
  }
  const names = repos.slice(0, REPOS_NAMED).map((one) => one.full_name);
  return {
    repo: null,
    error: `Repo inconnu : ${value}. Les repos de la base : ${names.join(', ')}${repos.length > REPOS_NAMED ? '…' : ''}.`,
  };
}

/** What the AI reads of a repo: its details, README (cut at `readmeChars`) and tree. */
export function describeRepo(repo: StoredRepo, readmeChars: number): Record<string, unknown> {
  const files = repo.tree.filter((path) => !path.endsWith('/'));
  return {
    repo: repo.full_name,
    url: `https://github.com/${repo.full_name}`,
    ...(repo.description ? { description: repo.description } : {}),
    languages: repo.languages,
    ...(repo.private ? { private: true } : {}),
    ...(repo.topics.length > 0 ? { topics: repo.topics } : {}),
    ...(repo.pushed_at ? { last_push: repo.pushed_at.slice(0, 10) } : {}),
    readme: repo.readme
      ? repo.readme.length > readmeChars
        ? `${repo.readme.slice(0, readmeChars)}…`
        : repo.readme
      : null,
    files,
    ...(repo.tree_truncated ? { more_files: true } : {}),
  };
}

export type RepoFileAnswer =
  | { ok: true; repo: string; path: string; text: string; truncated: boolean }
  | { ok: false; error: string };

/** A file of a repo of the base, cut at `chars`; an error the AI can read otherwise. */
export async function readRepoFile(
  store: LibrarianStore,
  reader: RepoReader,
  repoValue: string,
  pathValue: string,
  chars: number,
): Promise<RepoFileAnswer> {
  const found = await findRepo(store, repoValue);
  if (!found.repo) return { ok: false, error: found.error };
  const { repo } = found;
  const path = pathValue.trim().replace(/^\/+/, '');
  if (path === '' || path.split('/').includes('..') || path.endsWith('/')) {
    return { ok: false, error: `Chemin invalide : ${pathValue}. Donne le chemin d'un fichier.` };
  }
  const known = repo.tree.some((candidate) => candidate === path);
  if (!known && !repo.tree_truncated) {
    return { ok: false, error: `Ce fichier n'est pas dans ${repo.full_name} : ${path}.` };
  }
  const file = await reader.fetchFile(repo.full_name, path);
  switch (file.status) {
    case 'ok': {
      const cut = file.text.length > chars;
      return {
        ok: true,
        repo: repo.full_name,
        path,
        text: cut ? file.text.slice(0, chars) : file.text,
        truncated: cut || file.truncated,
      };
    }
    case 'binary':
      return { ok: false, error: `${path} n'est pas un fichier texte.` };
    case 'not_found':
      return {
        ok: false,
        error: repo.private
          ? `${repo.full_name} est privé, et DamdiPedia n’a plus de jeton GitHub qui le voit (Réglages → GitHub).`
          : `Fichier introuvable dans ${repo.full_name} : ${path}.`,
      };
    case 'unavailable':
      return { ok: false, error: 'GitHub ne répond pas pour l’instant.' };
    case 'token_rejected':
      return {
        ok: false,
        error:
          'GitHub n’accepte plus le jeton de DamdiPedia (expiré ou supprimé) : il faut le remplacer dans Réglages → GitHub.',
      };
  }
}
