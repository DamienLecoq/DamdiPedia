import type { Space } from '@damdipedia/shared';
import { CalendarDays, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { GOALS_HASH } from '@/calendar/year-goals';
import { Problem, SpaceDot } from '@/components/common';
import { NewSpaceDialog } from '@/components/NewSpaceDialog';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSetEntrySpaces } from '@/data/queries';
import { navText } from '@/texts/app';
import { entriesText } from '@/texts/entries';
import { describeError } from '@/texts/errors';
import { goalsText } from '@/texts/skills';

const chipClass =
  'inline-flex min-h-9 items-center gap-2 rounded-full border-2 border-border-strong px-3 text-[13px] font-extrabold';

/**
 * The spaces of an entry, as chips, and the menu that changes them, or makes a new one for it: at
 * least one stays. A `goal` may have none; its year leads to the others of that year, in the
 * calendar.
 */
export function EntrySpaces({
  entryId,
  spaceIds,
  spaces,
  goal,
}: {
  entryId: string;
  spaceIds: string[];
  spaces: Space[];
  goal?: { year: number | null };
}) {
  const setSpaces = useSetEntrySpaces(entryId);
  const [creating, setCreating] = useState(false);
  // While a change is on its way, show it already.
  const shown = (setSpaces.isPending ? setSpaces.variables : undefined) ?? spaceIds;
  // In the order of the sidebar.
  const chips = spaces.filter((space) => shown.includes(space.id));
  const choices = spaces.filter((space) => space.archived_at === null || shown.includes(space.id));
  const last = !goal && shown.length === 1;

  function toggle(spaceId: string, checked: boolean) {
    const next = checked ? [...shown, spaceId] : shown.filter((id) => id !== spaceId);
    if (next.length > 0 || goal) setSpaces.mutate(next);
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        role="group"
        aria-label={entriesText.spaces}
        className="flex flex-wrap items-center gap-2"
      >
        {goal && goal.year !== null && (
          <Link
            to={`/calendrier?annee=${goal.year}${GOALS_HASH}`}
            aria-label={goalsText.goalsOf(goal.year)}
            title={goalsText.goalsOf(goal.year)}
            className={`${chipClass} hover:bg-secondary`}
          >
            <CalendarDays aria-hidden="true" className="size-4" />
            {goal.year}
          </Link>
        )}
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
                  disabled={(checked && last) || setSpaces.isPending}
                  // Stays open: several spaces can be ticked in a row.
                  onSelect={(event) => event.preventDefault()}
                  onCheckedChange={(value) => toggle(space.id, value)}
                >
                  <SpaceDot color={space.color} />
                  {space.name}
                </DropdownMenuCheckboxItem>
              );
            })}
            {last && (
              <p className="px-3 py-2 text-sm text-muted-foreground">{entriesText.lastSpace}</p>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setCreating(true)}>
              <Plus aria-hidden="true" />
              {navText.newSpace}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {/* A goal is taken in with the creation, where it is checked. */}
      <NewSpaceDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(space) => !goal && setSpaces.mutate([...shown, space.id])}
        {...(goal && { goalId: entryId })}
      />
      {setSpaces.isError && <Problem>{describeError(setSpaces.error)}</Problem>}
    </div>
  );
}
