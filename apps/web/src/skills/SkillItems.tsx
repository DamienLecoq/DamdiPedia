import { ArrowDown, ArrowUp, Ellipsis, NotebookPen, Pencil, Trash2 } from 'lucide-react';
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

/**
 * The things to know of a skill (spec 6.4): checked with a click, renamed, put in order or
 * removed from their menu, and added one at a time at the end.
 */
export function SkillItems({ skillId }: { skillId: string }) {
  const items = useSkillItems(skillId);
  const update = useUpdateSkillItem(skillId);
  const remove = useDeleteSkillItem(skillId);
  const reorder = useReorderSkillItems(skillId);
  const [renaming, setRenaming] = useState<string | null>(null);

  if (items.isPending) return <Loading />;
  if (items.isError) return <LoadError error={items.error} onRetry={() => void items.refetch()} />;
  const list = items.data;
  const failed = [update, remove, reorder].find((mutation) => mutation.isError);

  function move(index: number, by: -1 | 1) {
    const ids = list.map((item) => item.id);
    const [moved] = ids.splice(index, 1);
    if (moved === undefined) return;
    ids.splice(index + by, 0, moved);
    reorder.mutate(ids);
  }

  return (
    <div className="flex flex-col gap-4">
      {list.length === 0 ? (
        <p className="text-muted-foreground">{skillsText.noItems}</p>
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
