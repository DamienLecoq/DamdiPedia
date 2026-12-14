import { createContext } from 'react';
import type { EntryTitle } from '@/data/repo';

/** What a mention shows: the current title of the entry it names, read once for the content. */
export interface MentionTitles {
  byId: ReadonlyMap<string, EntryTitle>;
  /** Titles have been read: an id missing from them names an entry that no longer exists. */
  loaded: boolean;
}

export const MentionTitlesContext = createContext<MentionTitles>({
  byId: new Map(),
  loaded: false,
});
