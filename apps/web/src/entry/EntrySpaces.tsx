import type { Space } from '@damdipedia/shared';
import { Plus } from 'lucide-react';
import { Link } from 'react-router';
import { Problem, SpaceDot } from '@/components/common';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSetEntrySpaces } from '@/data/queries';
import { entriesText } from '@/texts/entries';
import { describeError } from '@/texts/errors';

const chipClass =
  'inline-flex min-h-9 items-center gap-2 rounded-full border-2 border-border-strong px-3 text-[13px] font-extrabold';

/** The spaces of an entry, as chips, and the menu that changes them (at least one stays). */
export function EntrySpaces({
  entryId,
  spaceIds,
  spaces,
}: {
  entryId: string;
  spaceIds: string[];
  spaces: Space[];
}) {
  const setSpaces = useSetEntrySpaces(entryId);
  // While a change is on its way, show it already.
  const shown = (setSpaces.isPending ? setSpaces.variables : undefined) ?? spaceIds;
  // In the order of the sidebar.
  const chips = spaces.filter((space) => shown.includes(space.id));
  const choices = spaces.filter((space) => space.archived_at === null || shown.includes(space.id));

  function toggle(spaceId: string, checked: boolean) {
    const next = checked ? [...shown, spaceId] : shown.filter((id) => id !== spaceId);
    if (next.length > 0) setSpaces.mutate(next);
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        role="group"
        aria-label={entriesText.spaces}
        className="flex flex-wrap items-center gap-2"
      >
        {chips.map((space) => (
          <Link
            key={space.id}
            to={`/espaces/${space.id}`}
            className={`${chipClass} hover:bg-secondary`}
          >
            <SpaceDot color={space.color} />
            {space.name}
          </Link>
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={`${chipClass} border-dashed text-muted-foreground hover:bg-secondary hover:text-sidebar-foreground`}
            >
              <Plus aria-hidden="true" className="size-4" />
              {entriesText.addToSpace}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>{entriesText.spaces}</DropdownMenuLabel>
            {choices.map((space) => {
              const checked = shown.includes(space.id);
              return (
                <DropdownMenuCheckboxItem
                  key={space.id}
                  checked={checked}
                  disabled={(checked && shown.length === 1) || setSpaces.isPending}
                  // Stays open: several spaces can be ticked in a row.
                  onSelect={(event) => event.preventDefault()}
                  onCheckedChange={(value) => toggle(space.id, value)}
                >
                  <SpaceDot color={space.color} />
                  {space.name}
                </DropdownMenuCheckboxItem>
              );
            })}
            {shown.length === 1 && (
              <p className="px-3 py-2 text-sm text-muted-foreground">{entriesText.lastSpace}</p>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {setSpaces.isError && <Problem>{describeError(setSpaces.error)}</Problem>}
    </div>
  );
}
