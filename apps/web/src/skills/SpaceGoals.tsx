import { GOAL_STATUSES } from '@damdipedia/shared';
import { ChevronDown, Flag } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { GoalSummary } from '@/data/repo';
import { formatCalendarDay } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { goalsText } from '@/texts/skills';

const titleOf = (goal: GoalSummary) => goal.title.trim() || common.untitled;

/** What a goal says after its title: its end, else the day or the year it is for. */
function noteOf(goal: GoalSummary): string | null {
  if (goal.status !== 'open') return goalsText.status[goal.status];
  if (goal.target_date) return goalsText.target(formatCalendarDay(goal.target_date));
  return goal.year === null ? null : goalsText.forYear(goal.year);
}

/**
 * The goals of a space (spec 7), kept small: one line under its name with those still open, which
 * unfolds into all of them. No countdown, no « late »: a date is only a fact (P2). Nothing without
 * a goal, nor when the only ones left were given up.
 */
export function SpaceGoals({ goals }: { goals: readonly GoalSummary[] }) {
  const [unfolded, setUnfolded] = useState(false);
  const all = GOAL_STATUSES.flatMap((status) => goals.filter((goal) => goal.status === status));
  const open = all.filter((goal) => goal.status === 'open');
  const reached = all.filter((goal) => goal.status === 'reached').length;
  if (open.length + reached === 0) return null;

  const [only] = all;
  const line = open.length > 0 ? open.map(titleOf).join(' · ') : goalsText.reachedIn(reached);
  const lineClass =
    'flex min-h-9 max-w-full items-center gap-2.5 self-start text-left hover:text-foreground';
  return (
    <section
      aria-label={goalsText.title}
      className="-mt-4 flex flex-col text-[15px] text-muted-foreground"
    >
      {all.length === 1 && only ? (
        <Link to={`/fiches/${only.id}`} className={lineClass}>
          <Flag aria-hidden="true" className="size-4 shrink-0" />
          <GoalText goal={only} />
        </Link>
      ) : (
        <button
          type="button"
          aria-expanded={unfolded}
          aria-controls="space-goals"
          className={lineClass}
          onClick={() => setUnfolded(!unfolded)}
        >
          <Flag aria-hidden="true" className="size-4 shrink-0" />
          {/* Unfolded, the titles are just below: the line only says what they are. */}
          <span className={cn('truncate', !unfolded && 'sr-only')}>{goalsText.title}</span>
          {!unfolded && <span className="min-w-0 truncate">{line}</span>}
          <ChevronDown
            aria-hidden="true"
            className={cn('size-4 shrink-0 transition-transform', unfolded && 'rotate-180')}
          />
        </button>
      )}
      {unfolded && (
        <ul id="space-goals" className="flex flex-col pl-[26px]">
          {all.map((goal) => (
            <li key={goal.id}>
              <Link to={`/fiches/${goal.id}`} className="flex py-1.5 hover:text-foreground">
                <GoalText goal={goal} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function GoalText({ goal }: { goal: GoalSummary }) {
  const note = noteOf(goal);
  return (
    <span className="flex min-w-0 flex-wrap gap-x-3">
      <span
        className={cn('min-w-0 break-words', goal.status === 'open' && 'text-sidebar-foreground')}
      >
        {titleOf(goal)}
      </span>
      {note && <span className="text-sm leading-[22px]">{note}</span>}
    </span>
  );
}
