import type { EntryType } from '@damdipedia/shared';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { Problem, TypeIcon } from '@/components/common';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useFindEntries, useLinkEntries } from '@/data/queries';
import type { EntrySummary, LinkKind } from '@/data/repo';
import { common } from '@/texts/common';
import { linksText } from '@/texts/entries';
import { describeError } from '@/texts/errors';

type Choice = keyof typeof linksText.choices;

/** Each choice as a link: "contains Y" is "Y part of this entry". */
const CHOICES: Record<Choice, { kind: LinkKind; reversed: boolean }> = {
  related_to: { kind: 'related_to', reversed: false },
  part_of: { kind: 'part_of', reversed: false },
  contains: { kind: 'part_of', reversed: true },
  prerequisite_of: { kind: 'prerequisite_of', reversed: false },
  requires: { kind: 'prerequisite_of', reversed: true },
};

const SEARCH_DELAY_MS = 150;

/** What has been typed, once typing pauses: one search per pause, not per key. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [value]);
  return settled;
}

/**
 * Links an entry to another by hand (spec 5): the kind of link, then the entry, found by its
 * title. Choosing an entry makes the link at once.
 */
export function LinkEntryDialog({
  entry,
  types,
  open,
  onOpenChange,
  onLinked,
}: {
  entry: { id: string; title: string };
  types: EntryType[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLinked: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* Mounted while open: each opening starts afresh. */}
        <LinkPicker entry={entry} types={types} onLinked={onLinked} />
      </DialogContent>
    </Dialog>
  );
}

function LinkPicker({
  entry,
  types,
  onLinked,
}: {
  entry: { id: string; title: string };
  types: EntryType[];
  onLinked: () => void;
}) {
  const [choice, setChoice] = useState<Choice>('related_to');
  const [query, setQuery] = useState('');
  const settled = useSettled(query.trim());
  const found = useFindEntries(settled, entry.id);
  const link = useLinkEntries();
  const results = found.data ?? [];

  async function pick(other: EntrySummary) {
    const { kind, reversed } = CHOICES[choice];
    try {
      await link.mutateAsync(
        reversed
          ? { fromId: other.id, toId: entry.id, kind }
          : { fromId: entry.id, toId: other.id, kind },
      );
      onLinked();
    } catch {
      // Shown below from the mutation state.
    }
  }

  function onSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    // Enter takes the first entry found, once the list matches what is typed.
    const first = results[0];
    if (event.key === 'Enter' && first && settled === query.trim() && !found.isPlaceholderData) {
      event.preventDefault();
      void pick(first);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{linksText.dialogTitle}</DialogTitle>
        <DialogDescription>
          {linksText.dialogIntro(entry.title.trim() || common.untitled)}
        </DialogDescription>
      </DialogHeader>

      <label className="flex flex-col gap-2">
        <span className="font-extrabold">{linksText.kind}</span>
        <NativeSelect
          value={choice}
          onChange={(event) => setChoice(event.target.value as Choice)}
          disabled={link.isPending}
        >
          {(Object.keys(CHOICES) as Choice[]).map((key) => (
            <option key={key} value={key}>
              {linksText.choices[key]}
            </option>
          ))}
        </NativeSelect>
      </label>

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
          disabled={link.isPending}
        />
      </label>

      {found.isError ? (
        <Problem onRetry={() => void found.refetch()}>{describeError(found.error)}</Problem>
      ) : found.isSuccess && results.length === 0 ? (
        <p className="text-muted-foreground">
          {settled === '' ? linksText.noEntries : linksText.noResult}
        </p>
      ) : (
        <ul aria-label={linksText.results} className="flex flex-col gap-1">
          {results.map((other) => {
            const type = types.find((candidate) => candidate.id === other.type_id);
            return (
              <li key={other.id}>
                <button
                  type="button"
                  disabled={link.isPending}
                  onClick={() => void pick(other)}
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

      {link.isError && <Problem>{describeError(link.error)}</Problem>}
    </div>
  );
}
