import { ChevronRight, Flag } from 'lucide-react';
import { Link } from 'react-router';
import { useGoals } from '@/data/queries';
import { localDay } from '@/lib/dates';
import { common } from '@/texts/common';
import { goalsText } from '@/texts/skills';
import { GOALS_HASH, goalsOfDay } from './year-goals';

/**
 * A few goals of the year, in small, at the end of « Aujourd’hui » (spec 7): a reminder of what
 * the user would like to do, and the way to all of them. Nothing to check, no count (P2); nothing
 * at all without a goal for this year, or while they load.
 */
export function TodayGoals() {
  const goals = useGoals();
  const today = localDay();
  const year = Number(today.slice(0, 4));
  const shown = goalsOfDay(goals.data ?? [], today);
  if (shown.length === 0) return null;
  return (
    <section aria-labelledby="today-goals" className="flex flex-col gap-1 text-[15px]">
      <h2 id="today-goals" className="text-sm font-extrabold text-muted-foreground">
        <Link
          to={`/calendrier?annee=${year}${GOALS_HASH}`}
          className="inline-flex items-center gap-1 hover:text-foreground"
        >
          {goalsText.yearTitle(year)}
          <ChevronRight aria-hidden="true" className="size-4" />
        </Link>
      </h2>
      <ul className="flex flex-col">
        {shown.map((goal) => (
          <li key={goal.id}>
            <Link
              to={`/fiches/${goal.id}`}
              className="flex items-start gap-2.5 py-1 text-muted-foreground hover:text-foreground"
            >
              <Flag aria-hidden="true" className="mt-1 size-4 shrink-0" />
              <span className="min-w-0 break-words">{goal.title.trim() || common.untitled}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
