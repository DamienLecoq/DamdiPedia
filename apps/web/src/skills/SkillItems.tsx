import {
  ArrowDown,
  ArrowUp,
  Check,
  Ellipsis,
  Grid2x2,
  List,
  NotebookPen,
  Pencil,
  Trash2,
} from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { LoadError, Loading, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Checkbox } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import {
  useAddSkillItem,
  useDeleteSkillItem,
  useReorderSkillItems,
  useSkillItems,
  useUpdateSkillItem,
} from '@/data/queries';
import type { SkillItem } from '@/data/repo';
import { cn } from '@/lib/utils';
import { describeError } from '@/texts/errors';
import { skillsText } from '@/texts/skills';
import { ItemResourceLink } from './ItemResourceLink';

/** Things to know this short, and this many, read best as a grid: kana, chords, notes. */
const GRID_LABEL = 10;
const GRID_MIN = 4;

/** Do these things to know read as a grid, one per cell? */
function fitsGrid(items: readonly Pick<SkillItem, 'label'>[]): boolean {
  return items.length >= GRID_MIN && items.every((item) => [...item.label].length <= GRID_LABEL);
}

/**
 * The things to know of a skill (spec 6.4): checked with a click, renamed, put in order or
 * removed from their menu, and added one at a time at the end. Short ones (a character, a chord)
 * show as a grid, a cell each, checked with a click; the list stays one click away.
 */
export function SkillItems({ skillId }: { skillId: string }) {
  const items = useSkillItems(skillId);
  const update = useUpdateSkillItem(skillId);
  const remove = useDeleteSkillItem(skillId);
  const reorder = useReorderSkillItems(skillId);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [display, setDisplay] = useState<'grid' | 'list' | null>(null);

  if (items.isPending) return <Loading />;
  if (items.isError) return <LoadError error={items.error} onRetry={() => void items.refetch()} />;
  const list = items.data;
  const failed = [update, remove, reorder].find((mutation) => mutation.isError);
  const gridable = fitsGrid(list);
  const shown = gridable ? (display ?? 'grid') : 'list';

  function move(index: number, by: -1 | 1) {
    const ids = list.map((item) => item.id);
    const [moved] = ids.splice(index, 1);
    if (moved === undefined) return;
    ids.splice(index + by, 0, moved);
    reorder.mutate(ids);
  }

  return (
    <div className="flex flex-col gap-4">
      {gridable && (
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label={skillsText.itemsDisplay}
            className="flex rounded-lg border-2 border-border p-0.5"
          >
            {(['grid', 'list'] as const).map((option) => {
              const Icon = option === 'grid' ? Grid2x2 : List;
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={shown === option}
                  onClick={() => setDisplay(option)}
                  className={cn(
                    'flex min-h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-extrabold',
                    shown === option
                      ? 'bg-secondary text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon aria-hidden="true" className="size-4" />
                  {option === 'grid' ? skillsText.asGrid : skillsText.asList}
                </button>
              );
            })}
          </div>
          {shown === 'grid' && (
            <p className="text-sm text-muted-foreground">{skillsText.gridHint}</p>
          )}
        </div>
      )}
      {list.length === 0 ? (
        <p className="text-muted-foreground">{skillsText.noItems}</p>
      ) : shown === 'grid' ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-2">
          {list.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={item.done}
                onClick={() => update.mutate({ id: item.id, patch: { done: !item.done } })}
                className={cn(
                  'relative flex min-h-16 w-full items-center justify-center rounded-xl border-2 px-1.5 py-2 text-center font-extrabold break-words',
                  [...item.label].length <= 2 ? 'text-2xl' : 'text-base',
                  item.done
                    ? 'border-primary bg-primary/15 text-foreground'
                    : 'border-border text-sidebar-foreground hover:border-border-strong hover:bg-secondary',
                )}
              >
                {item.label}
                {item.done && (
                  <Check
                    aria-hidden="true"
                    className="absolute top-1 right-1 size-3.5 text-primary"
                  />
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="flex flex-col gap-1">
          {list.map((item, index) =>
            renaming === item.id ? (
              <li key={item.id}>
                <RenameItem
                  item={item}
                  onDone={(label) => {
                    setRenaming(null);
                    if (label !== null && label !== item.label) {
                      update.mutate({ id: item.id, patch: { label } });
                    }
                  }}
                />
              </li>
            ) : (
              <li
                key={item.id}
                className="flex min-h-11 items-center gap-3 rounded-lg px-2 hover:bg-secondary"
              >
                <Checkbox
                  id={`skill-item-${item.id}`}
                  checked={item.done}
                  onChange={(event) =>
                    update.mutate({ id: item.id, patch: { done: event.target.checked } })
                  }
                />
                <div className="flex min-w-0 flex-1 flex-col py-2">
                  <label
                    htmlFor={`skill-item-${item.id}`}
                    className={cn('break-words', item.done && 'text-muted-foreground')}
                  >
                    {item.label}
                  </label>
                  {item.resources.map((resource) => (
                    <ItemResourceLink
                      key={`${resource.entry_id}-${resource.file_id}-${resource.page}`}
                      resource={resource}
                    />
                  ))}
                </div>
                {item.evidence_entry_id && (
                  <Link
                    to={`/fiches/${item.evidence_entry_id}`}
                    aria-label={skillsText.seeEvidence(item.label)}
                    title={skillsText.seeEvidence(item.label)}
                    className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <NotebookPen aria-hidden="true" className="size-[18px]" />
                  </Link>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="size-9 shrink-0 px-0"
                      aria-label={skillsText.itemMenu(item.label)}
                    >
                      <Ellipsis aria-hidden="true" className="size-5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setRenaming(item.id)}>
                      <Pencil aria-hidden="true" />
                      {skillsText.rename}
                    </DropdownMenuItem>
                    {index > 0 && (
                      <DropdownMenuItem onSelect={() => move(index, -1)}>
                        <ArrowUp aria-hidden="true" />
                        {skillsText.moveUp}
                      </DropdownMenuItem>
                    )}
                    {index < list.length - 1 && (
                      <DropdownMenuItem onSelect={() => move(index, 1)}>
                        <ArrowDown aria-hidden="true" />
                        {skillsText.moveDown}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onSelect={() => remove.mutate(item.id)}>
                      <Trash2 aria-hidden="true" />
                      {skillsText.remove}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            ),
          )}
        </ul>
      )}
      {failed?.error && <Problem>{describeError(failed.error)}</Problem>}
      <AddItem skillId={skillId} />
    </div>
  );
}

/** A new name, saved with Entrée or on leaving the field; Échap keeps the old one. */
function RenameItem({ item, onDone }: { item: SkillItem; onDone: (label: string | null) => void }) {
  const [label, setLabel] = useState(item.label);
  // Once: leaving the field after Échap must not save what was typed.
  const closed = useRef(false);
  const close = (value: string | null) => {
    if (closed.current) return;
    closed.current = true;
    onDone(value);
  };
  const finish = () => close(label.trim() === '' ? null : label.trim());
  return (
    <Input
      autoFocus
      aria-label={skillsText.renameLabel(item.label)}
      maxLength={300}
      value={label}
      onChange={(event) => setLabel(event.target.value)}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          finish();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          close(null);
        }
      }}
    />
  );
}

/** One thing at a time; the field stays open for the next one. */
function AddItem({ skillId }: { skillId: string }) {
  const add = useAddSkillItem(skillId);
  const [label, setLabel] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (label.trim() === '') return;
    try {
      await add.mutateAsync(label);
      setLabel('');
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
      <div className="flex gap-2">
        <Input
          aria-label={skillsText.addItem}
          maxLength={300}
          placeholder={skillsText.addItemPlaceholder}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <Button
          type="submit"
          variant="outline"
          className="shrink-0"
          disabled={add.isPending || label.trim() === ''}
        >
          {skillsText.add}
        </Button>
      </div>
      {add.isError && <Problem>{describeError(add.error)}</Problem>}
    </form>
  );
}
