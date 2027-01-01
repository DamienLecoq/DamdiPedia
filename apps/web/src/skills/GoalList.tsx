import { GOAL_STATUSES } from '@damdipedia/shared';
import { Flag, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import type { GoalSummary } from '@/data/repo';
import { formatCalendarDay } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { goalsText } from '@/texts/skills';

/**
 * The goals of a space (spec 5): a title, a status, and a date or a year if one was chosen. No
 * countdown, no « late »: a date is only a fact (P2). A goal opens as an entry. Those still open
 * come first: years of goals reached pile up behind them.
 */
export function GoalList({ goals, onNew }: { goals: GoalSummary[]; onNew: () => void }) {
  const shown = GOAL_STATUSES.flatMap((status) => goals.filter((goal) => goal.status === status));
  return (
    <section aria-labelledby="space-goals" className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <h2 id="space-goals" className="flex-1 text-[22px] font-extrabold">
          {goalsText.title}
        </h2>
        <Button variant="outline" size="sm" onClick={onNew}>
          <Plus aria-hidden="true" className="size-5" />
          {goalsText.newGoal}
        </Button>
      </div>
      {goals.length === 0 ? (
        <p className="rounded-2xl border-2 border-dashed border-border p-6 text-muted-foreground">
          {goalsText.none}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((goal) => (
            <li key={goal.id}>
              <Link
                to={`/fiches/${goal.id}`}
                className="flex items-center gap-4 rounded-xl border-2 border-border bg-card p-4 hover:bg-secondary"
              >
                <Flag aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span
                    className={cn(
                      'font-extrabold break-words',
                      goal.status !== 'open' && 'text-muted-foreground',
                    )}
                  >
                    {goal.title.trim() || common.untitled}
                  </span>
                  {(goal.target_date ?? goal.year) !== null && (
                    <span className="text-[15px] text-muted-foreground">
                      {goal.target_date
                        ? goalsText.target(formatCalendarDay(goal.target_date))
                        : goal.year && goalsText.forYear(goal.year)}
                    </span>
                  )}
                </span>
                <span className="shrink-0 rounded-full border-2 border-border-strong px-3 py-0.5 text-[13px] font-extrabold text-muted-foreground">
                  {goalsText.status[goal.status]}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
