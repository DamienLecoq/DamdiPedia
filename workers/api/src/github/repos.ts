import type { LibrarianStore, StoredRepo } from '../librarian/store';

/**
 * Repos of the base (spec 8.8, step 4 lot 3): the app keeps each repo's details, README and tree
 * when it shows a « Repo GitHub » field. The AI reads them from the base; a file is read on demand
 * from raw.githubusercontent.com, which GitHub's API limit does not count. Only the repos of the
 * base can be read, and only paths of their tree when it is complete.
 */

export type RepoFile =
  | { status: 'ok'; text: string; truncated: boolean }
  | { status: 'not_found' }
  | { status: 'binary' }
  | { status: 'unavailable' };

export interface RepoReader {
  /** A file of a public repo, on its default branch. */
  fetchFile(fullName: string, path: string): Promise<RepoFile>;
}

/** The longest file read: beyond, it is cut. */
const MAX_BYTES = 200_000;

export function createGithubReader(fetcher: typeof fetch = fetch): RepoReader {
  return {
    async fetchFile(fullName, path) {
      const url = `https://raw.githubusercontent.com/${fullName}/HEAD/${path
        .split('/')
        .map(encodeURIComponent)
        .join('/')}`;
      let response: Response;
      try {
        response = await fetcher(url, { headers: { 'User-Agent': 'DamdiPedia' } });
      } catch {
        return { status: 'unavailable' };
      }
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
    },
  };
}

function sameRef(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** A repo of the base, by "owner/name" (as a field holds it) or by its address. */
export async function findRepo(store: LibrarianStore, value: string): Promise<StoredRepo | null> {
  const wanted = value
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '');
  const repos = await store.listRepos();
  return repos.find((repo) => sameRef(repo.ref, wanted) || sameRef(repo.full_name, wanted)) ?? null;
}

/** What the AI reads of a repo: its details, README (cut at `readmeChars`) and tree. */
export function describeRepo(repo: StoredRepo, readmeChars: number): Record<string, unknown> {
  const files = repo.tree.filter((path) => !path.endsWith('/'));
  return {
    repo: repo.full_name,
    url: `https://github.com/${repo.full_name}`,
    ...(repo.description ? { description: repo.description } : {}),
    languages: repo.languages,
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
  const repo = await findRepo(store, repoValue);
  if (!repo) {
    return {
      ok: false,
      error: `Repo inconnu : ${repoValue}. Seuls les repos d'un champ « Repo GitHub » de la base se lisent.`,
    };
  }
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
      return { ok: false, error: `Fichier introuvable dans ${repo.full_name} : ${path}.` };
    case 'unavailable':
      return { ok: false, error: 'GitHub ne répond pas pour l’instant.' };
  }
}
