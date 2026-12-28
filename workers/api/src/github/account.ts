import type { ApiConfig } from '@damdipedia/shared';
import type { LibrarianStore } from '../librarian/store';
import { withToken, type RepoReader } from './repos';
import { decryptToken } from './token';

/**
 * The user's GitHub token (step 10), opened by the Worker: null when none was given, the Worker
 * has no key, or it no longer opens (the key changed).
 */
export async function githubTokenOf(
  store: LibrarianStore,
  config: ApiConfig,
  userId: string,
): Promise<string | null> {
  if (!config.REPO_TOKEN_KEY) return null;
  const account = await store.getGithubAccount();
  if (!account) return null;
  return decryptToken(account.token_cipher, config.REPO_TOKEN_KEY, userId);
}

/** The files of the repos, read with the user's token when there is one. */
export function readerFor(
  reader: RepoReader,
  store: LibrarianStore,
  config: ApiConfig,
  userId: string,
): RepoReader {
  return withToken(reader, () => githubTokenOf(store, config, userId));
}
