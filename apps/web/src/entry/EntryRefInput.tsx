import type { FieldDef } from '@damdipedia/shared';
import { X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { TypeIcon } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useEntryTitles, useTypes } from '@/data/queries';
import { common } from '@/texts/common';
import { entriesText } from '@/texts/entries';
import { EntrySearch } from './EntrySearch';

/**
 * A field linking to an entry (spec 10.3, entry_ref): the entry chosen, a way to change it or take
 * it away. Of the type the field asks for, when it asks for one. The base links the two entries.
 */
export function EntryRefInput({
  id,
  def,
  value,
  entryId = '',
  describedBy,
  onChange,
}: {
  id: string;
  def: FieldDef;
  value: string | undefined;
  /** The entry that holds the field: never offered. */
  entryId?: string;
  describedBy?: string;
  onChange: (value: string | undefined) => void;
}) {
  const [picking, setPicking] = useState(false);
  const types = useTypes();
  const titles = useEntryTitles(value ? [value] : []);
  const typeList = types.data ?? [];
  const refType = typeList.find((type) => type.id === def.ref_type_id) ?? null;
  const target = titles.data?.find((candidate) => candidate.id === value);
  const targetType = typeList.find((type) => type.id === target?.type_id);
  const title = target ? target.title.trim() || common.untitled : entriesText.refGone;

  return (
    <div className="flex min-h-[52px] flex-wrap items-center gap-2">
      {value && (titles.isPending || target) ? (
        <Link
          to={`/fiches/${value}`}
          className="flex min-h-11 max-w-full min-w-0 items-center gap-2 rounded-xl border-2 border-border-strong px-3 font-extrabold text-info hover:bg-secondary"
        >
          <TypeIcon icon={targetType?.icon ?? null} className="size-5 shrink-0" />
          <span className="truncate">{titles.isPending ? '…' : title}</span>
          {target?.deleted && (
            <span className="shrink-0 text-sm font-bold text-muted-foreground">
              {entriesText.refInTrash}
            </span>
          )}
        </Link>
      ) : (
        value && <span className="text-muted-foreground">{entriesText.refGone}</span>
      )}
      <Button
        id={id}
        variant="outline"
        size="sm"
        aria-describedby={describedBy}
        onClick={() => setPicking(true)}
      >
        {value ? entriesText.refChange : entriesText.refChoose}
      </Button>
      {value && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={entriesText.refRemove(title)}
          title={entriesText.refRemove(title)}
          onClick={() => onChange(undefined)}
        >
          <X aria-hidden="true" className="size-5" />
        </Button>
      )}

      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent>
          {/* Mounted while open: each opening starts afresh. */}
          <div className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>{def.label}</DialogTitle>
              <DialogDescription>{entriesText.refIntro(refType?.name ?? null)}</DialogDescription>
            </DialogHeader>
            <EntrySearch
              types={typeList}
              exclude={entryId}
              typeId={def.ref_type_id ?? ''}
              noEntries={entriesText.refNoEntries(refType?.name ?? null)}
              onPick={(entry) => {
                onChange(entry.id);
                setPicking(false);
              }}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
