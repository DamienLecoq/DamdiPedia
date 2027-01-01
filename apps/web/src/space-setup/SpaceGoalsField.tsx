import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/form-controls';
import type { GoalSummary } from '@/data/repo';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { spaceSetupText } from '@/texts/spaces';

/**
 * The goals a new space takes in (spec 6.2): a goal may have been written long before its space.
 * Those its name speaks of are shown, the others that are in no space are a click away. Nothing
 * when there is none of either.
 */
export function SpaceGoalsField({
  about,
  others,
  isKept,
  onKeep,
}: {
  about: readonly GoalSummary[];
  others: readonly GoalSummary[];
  isKept: (goal: GoalSummary) => boolean;
  onKeep: (goal: GoalSummary, kept: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  // One kept stays in view, whatever the name becomes.
  const shown = [...about, ...others.filter((goal) => open || isKept(goal))];
  const more = open || others.some((goal) => !isKept(goal));
  if (about.length + others.length === 0) return null;

  return (
    <fieldset className="flex min-w-0 flex-col gap-1">
      <legend className="mb-1 text-[15px] font-extrabold text-sidebar-foreground">
        {spaceSetupText.goals}
      </legend>
      {shown.length > 0 && (
        <ul id="new-space-goals" className="flex max-h-56 flex-col overflow-y-auto">
          {shown.map((goal) => (
            <li key={goal.id}>
              <label className="flex cursor-pointer items-start gap-3 py-1.5">
                <Checkbox
                  className="mt-0.5"
                  checked={isKept(goal)}
                  onChange={(event) => onKeep(goal, event.target.checked)}
                />
                <span className="min-w-0 break-words">{goal.title.trim() || common.untitled}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {more && (
        <Button
          variant="ghost"
          size="sm"
          className="-ml-4 self-start text-muted-foreground"
          aria-expanded={open}
          aria-controls="new-space-goals"
          onClick={() => setOpen(!open)}
        >
          {spaceSetupText.otherGoals}
          <ChevronDown
            aria-hidden="true"
            className={cn('size-4 transition-transform', open && 'rotate-180')}
          />
        </Button>
      )}
    </fieldset>
  );
}
