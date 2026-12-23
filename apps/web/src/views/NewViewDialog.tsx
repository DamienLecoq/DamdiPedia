import {
  DEFAULT_TIERS,
  isBoardKind,
  VIEW_LAYOUTS,
  type EntryType,
  type ViewLayout,
} from '@damdipedia/shared';
import { useState, type FormEvent } from 'react';
import { FormField, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useCreateView } from '@/data/queries';
import { cn } from '@/lib/utils';
import { describeError } from '@/texts/errors';
import { viewsText } from '@/texts/views';
import { coverColumns, dateColumns, DEFAULT_HIDDEN, viewColumns } from './engine';
import { LAYOUT_ICONS } from './layouts';

/**
 * A new view of a space (spec 3): its layout and the entries it shows. The name can stay empty:
 * the type's, or the layout's, is taken. Sort, filters and groups come after, on the view itself.
 */
export function NewViewDialog({
  spaceId,
  types,
  open,
  onOpenChange,
  onCreated,
}: {
  spaceId: string;
  /** The types offered: those of the space. */
  types: EntryType[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (viewId: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* Mounted while open: each opening starts afresh. */}
        <NewViewForm spaceId={spaceId} types={types} onCreated={onCreated} />
      </DialogContent>
    </Dialog>
  );
}

function NewViewForm({
  spaceId,
  types,
  onCreated,
}: {
  spaceId: string;
  types: EntryType[];
  onCreated: (viewId: string) => void;
}) {
  const create = useCreateView();
  const [name, setName] = useState('');
  const [layout, setLayout] = useState<ViewLayout>('table');
  // A space of one type shows it by default: its fields become columns.
  const [typeId, setTypeId] = useState(types.length === 1 ? (types[0]?.id ?? '') : '');
  const type = types.find((candidate) => candidate.id === typeId) ?? null;
  const defaultName = type?.name ?? viewsText.layouts[layout];
  // A columns view needs a field of the type holding one choice: a column per option.
  const boardFields = (type?.fields ?? []).filter((def) => isBoardKind(def.kind));
  const [boardKey, setBoardKey] = useState('');
  const boardField =
    boardFields.find((def) => def.key === boardKey) ??
    boardFields.find((def) => def.kind === 'status') ??
    boardFields[0] ??
    null;
  const blocked = layout === 'board' && !boardField;
  // A timeline or a calendar places its entries on a date: a date field of the type, by default.
  const dated = layout === 'timeline' || layout === 'calendar';
  const dates = dateColumns(viewColumns(type));
  const [dateKey, setDateKey] = useState('');
  const date = dates.find((column) => column.key === dateKey) ?? dates[0] ?? null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (blocked) return;
    const covered = layout === 'gallery' || layout === 'tierlist';
    const cover = covered ? (coverColumns(viewColumns(type))[0]?.key ?? null) : null;
    try {
      const view = await create.mutateAsync({
        spaceId,
        typeId: type?.id ?? null,
        name: name.trim() || defaultName,
        layout,
        config: {
          sort: null,
          filters: [],
          group_by: layout === 'board' ? (boardField?.key ?? null) : null,
          hidden: DEFAULT_HIDDEN,
          cover,
          ...(layout === 'tierlist' && { tiers: DEFAULT_TIERS.map((tier) => ({ ...tier })) }),
          ...(dated && date && { date_by: date.key }),
        },
      });
      onCreated(view.id);
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{viewsText.newView}</DialogTitle>
        <DialogDescription>{viewsText.newViewIntro}</DialogDescription>
      </DialogHeader>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-[15px] font-extrabold text-sidebar-foreground">
          {viewsText.layout}
        </legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {VIEW_LAYOUTS.map((option) => {
            const Icon = LAYOUT_ICONS[option];
            const chosen = layout === option;
            return (
              <label
                key={option}
                className={cn(
                  'flex cursor-pointer flex-col gap-1 rounded-xl border-2 p-4 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring',
                  chosen ? 'border-primary bg-accent' : 'border-border-strong hover:bg-secondary',
                )}
              >
                <input
                  type="radio"
                  name="view-layout"
                  value={option}
                  checked={chosen}
                  onChange={() => setLayout(option)}
                  className="sr-only"
                />
                <span className="flex items-center gap-2 font-extrabold">
                  <Icon aria-hidden="true" className="size-5" />
                  {viewsText.layouts[option]}
                </span>
                <span className="text-sm text-muted-foreground">
                  {viewsText.layoutHints[option]}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <FormField label={viewsText.type} htmlFor="new-view-type" hint={viewsText.typeHint}>
        <NativeSelect
          id="new-view-type"
          value={typeId}
          onChange={(event) => setTypeId(event.target.value)}
        >
          <option value="">{viewsText.allTypes}</option>
          {types.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.name}
            </option>
          ))}
        </NativeSelect>
      </FormField>

      {layout === 'board' &&
        (boardField ? (
          <FormField
            label={viewsText.boardField}
            htmlFor="new-view-board-field"
            hint={viewsText.boardFieldHint}
          >
            <NativeSelect
              id="new-view-board-field"
              value={boardField.key}
              onChange={(event) => setBoardKey(event.target.value)}
            >
              {boardFields.map((def) => (
                <option key={def.key} value={def.key}>
                  {def.label}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        ) : (
          <p className="text-sm text-muted-foreground">{viewsText.boardNeedsField}</p>
        ))}

      {dated && date && (
        <FormField
          label={viewsText.dateField}
          htmlFor="new-view-date"
          hint={viewsText.dateFieldHint}
        >
          <NativeSelect
            id="new-view-date"
            value={date.key}
            onChange={(event) => setDateKey(event.target.value)}
          >
            {dates.map((column) => (
              <option key={column.key} value={column.key}>
                {column.label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}

      <FormField label={viewsText.name} htmlFor="new-view-name">
        <Input
          id="new-view-name"
          maxLength={60}
          placeholder={defaultName}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </FormField>

      {create.isError && <Problem>{describeError(create.error)}</Problem>}
      <DialogFooter>
        <Button type="submit" disabled={create.isPending || blocked}>
          {create.isPending ? viewsText.creating : viewsText.create}
        </Button>
      </DialogFooter>
    </form>
  );
}
