import { VIEW_LAYOUTS, type EntryType, type ViewLayout } from '@damdipedia/shared';
import { LayoutGrid, Table2 } from 'lucide-react';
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
import { coverColumns, DEFAULT_HIDDEN, viewColumns } from './engine';

const LAYOUT_ICONS = { table: Table2, gallery: LayoutGrid } as const;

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

  async function submit(event: FormEvent) {
    event.preventDefault();
    const cover = layout === 'gallery' ? (coverColumns(viewColumns(type))[0]?.key ?? null) : null;
    try {
      const view = await create.mutateAsync({
        spaceId,
        typeId: type?.id ?? null,
        name: name.trim() || defaultName,
        layout,
        config: { sort: null, filters: [], group_by: null, hidden: DEFAULT_HIDDEN, cover },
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
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? viewsText.creating : viewsText.create}
        </Button>
      </DialogFooter>
    </form>
  );
}
