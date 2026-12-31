import type { EntryType } from '@damdipedia/shared';
import { useState, type KeyboardEvent } from 'react';
import { Problem, TypeIcon } from '@/components/common';
import { Input } from '@/components/ui/input';
import { useFindEntries } from '@/data/queries';
import type { EntrySummary } from '@/data/repo';
import { useSettled } from '@/lib/useSettled';
import { waitsForNetwork } from '@/search/describe';
import { searchText } from '@/texts/app';
import { common } from '@/texts/common';
import { linksText } from '@/texts/entries';
import { describeError } from '@/texts/errors';

/**
 * Finds an entry by its title, to link to it (spec 5): a search box and the entries found. Enter
 * takes the first one, once the list matches what is typed.
 */
export function EntrySearch({
  types,
  exclude = '',
  typeId = '',
  noEntries = linksText.noEntries,
  disabled = false,
  onPick,
}: {
  types: readonly EntryType[];
  /** The entry being changed: never offered. */
  exclude?: string;
  /** Only entries of this type. */
  typeId?: string;
  /** Shown when there is no entry at all to offer. */
  noEntries?: string;
  disabled?: boolean;
  onPick: (entry: EntrySummary) => void;
}) {
  const [query, setQuery] = useState('');
  const settled = useSettled(query.trim());
  const found = useFindEntries(settled, exclude, true, typeId);
  const results = found.data ?? [];

  function onSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    const first = results[0];
    if (event.key === 'Enter' && first && settled === query.trim() && !found.isPlaceholderData) {
      event.preventDefault();
      onPick(first);
    }
  }

  return (
    <>
      <label className="flex flex-col gap-2">
        <span className="font-extrabold">{linksText.search}</span>
        <Input
          type="search"
          autoFocus
          autoComplete="off"
          placeholder={linksText.searchPlaceholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onSearchKey}
          disabled={disabled}
        />
      </label>

      {found.isError ? (
        <Problem onRetry={() => void found.refetch()}>{describeError(found.error)}</Problem>
      ) : waitsForNetwork(found) ? (
        <p role="status" className="text-muted-foreground">
          {searchText.offline}
        </p>
      ) : found.isSuccess && results.length === 0 ? (
        <p className="text-muted-foreground">{settled === '' ? noEntries : linksText.noResult}</p>
      ) : (
        <ul aria-label={linksText.results} className="flex flex-col gap-1">
          {results.map((other) => {
            const type = types.find((candidate) => candidate.id === other.type_id);
            return (
              <li key={other.id}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPick(other)}
                  className="flex min-h-12 w-full items-center gap-3 rounded-xl border-2 border-border-strong px-4 py-2 text-left hover:border-primary hover:bg-accent disabled:opacity-60"
                >
                  <TypeIcon
                    icon={type?.icon ?? null}
                    className="size-5 shrink-0 text-sidebar-foreground"
                  />
                  <span className="min-w-0 flex-1 font-extrabold break-words">
                    {other.title || common.untitled}
                  </span>
                  {type && <span className="text-sm text-muted-foreground">{type.name}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
