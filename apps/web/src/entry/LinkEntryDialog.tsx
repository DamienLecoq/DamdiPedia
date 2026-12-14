import type { EntryType } from '@damdipedia/shared';
import { useState } from 'react';
import { Problem } from '@/components/common';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/form-controls';
import { useLinkEntries } from '@/data/queries';
import type { EntrySummary, LinkKind } from '@/data/repo';
import { common } from '@/texts/common';
import { linksText } from '@/texts/entries';
import { describeError } from '@/texts/errors';
import { EntrySearch } from './EntrySearch';

type Choice = keyof typeof linksText.choices;

/** Each choice as a link: "contains Y" is "Y part of this entry". */
const CHOICES: Record<Choice, { kind: LinkKind; reversed: boolean }> = {
  related_to: { kind: 'related_to', reversed: false },
  part_of: { kind: 'part_of', reversed: false },
  contains: { kind: 'part_of', reversed: true },
  prerequisite_of: { kind: 'prerequisite_of', reversed: false },
  requires: { kind: 'prerequisite_of', reversed: true },
};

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
  const link = useLinkEntries();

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

      <EntrySearch
        types={types}
        exclude={entry.id}
        disabled={link.isPending}
        onPick={(other) => void pick(other)}
      />

      {link.isError && <Problem>{describeError(link.error)}</Problem>}
    </div>
  );
}
