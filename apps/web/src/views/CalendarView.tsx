import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import type { SpaceEntry } from '@/data/repo';
import {
  addMonths,
  calendarDays,
  dayDate,
  formatCalendarDay,
  formatMonth,
  localDay,
} from '@/lib/dates';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { viewsText } from '@/texts/views';
import { entriesByDay, type ViewColumn } from './engine';

/** At most this many titles in a day: the others are counted, and listed once the day is chosen. */
const DAY_TITLES = 3;

/**
 * A calendar view (spec 3): a month in weeks, each entry on the day of a date. A day chosen lists
 * its entries under the month; on a narrow screen, the days only count theirs.
 */
export function CalendarView({
  name,
  entries,
  date,
}: {
  name: string;
  entries: SpaceEntry[];
  /** The date that places each entry. */
  date: ViewColumn;
}) {
  const today = localDay();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [chosen, setChosen] = useState<string | null>(null);
  const { days, undated } = entriesByDay(entries, date);
  const byDay = new Map(days.map(({ day, entries: list }) => [day, list]));
  const chosenEntries = chosen ? (byDay.get(chosen) ?? []) : [];

  function show(next: string) {
    setMonth(next);
    setChosen(null);
  }

  return (
    <section aria-label={viewsText.calendar(name)} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-40 flex-1 text-lg font-extrabold">{formatMonth(month)}</h3>
        {month !== today.slice(0, 7) && (
          <Button variant="outline" size="sm" onClick={() => show(today.slice(0, 7))}>
            {viewsText.thisMonth}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="size-9 px-0"
          aria-label={viewsText.previousMonth}
          onClick={() => show(addMonths(month, -1))}
        >
          <ChevronLeft aria-hidden="true" className="size-5" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="size-9 px-0"
          aria-label={viewsText.nextMonth}
          onClick={() => show(addMonths(month, 1))}
        >
          <ChevronRight aria-hidden="true" className="size-5" />
        </Button>
      </div>

      <div className="grid grid-cols-7 overflow-hidden rounded-xl border-2 border-border">
        {viewsText.weekDays.map((weekDay) => (
          <p
            key={weekDay}
            aria-hidden="true"
            className="border-b-2 border-border bg-secondary py-1.5 text-center text-xs font-extrabold text-muted-foreground"
          >
            {weekDay}
          </p>
        ))}
        {calendarDays(month).map((day, index) => {
          const list = byDay.get(day) ?? [];
          const outside = !day.startsWith(month);
          return (
            <div
              key={day}
              className={cn(
                'flex min-h-16 min-w-0 flex-col gap-1 border-border p-1 sm:min-h-24',
                index % 7 !== 6 && 'border-r',
                index >= 7 && 'border-t',
                outside && 'bg-secondary/40',
                chosen === day && 'bg-accent',
              )}
            >
              <button
                type="button"
                aria-pressed={chosen === day}
                aria-label={viewsText.dayEntries(formatCalendarDay(day), list.length)}
                onClick={() => setChosen(chosen === day ? null : day)}
                className={cn(
                  'self-start rounded-md px-1.5 py-0.5 text-sm font-extrabold hover:bg-secondary',
                  outside && 'text-muted-foreground',
                  day === today && 'bg-primary text-primary-foreground hover:bg-primary/85',
                )}
              >
                {dayDate(day).getDate()}
              </button>
              {list.length > 0 && (
                <span
                  aria-hidden="true"
                  className="self-start rounded-full bg-primary/25 px-1.5 text-[11px] font-extrabold sm:hidden"
                >
                  {list.length}
                </span>
              )}
              <ul className="hidden min-w-0 flex-col gap-0.5 sm:flex">
                {list.slice(0, DAY_TITLES).map((entry) => (
                  <li key={entry.id} className="min-w-0">
                    <Link
                      to={`/fiches/${entry.id}`}
                      className="block truncate rounded-md bg-primary/15 px-1.5 py-0.5 text-xs font-bold hover:bg-primary/30"
                    >
                      {entry.title.trim() || common.untitled}
                    </Link>
                  </li>
                ))}
                {list.length > DAY_TITLES && (
                  <li aria-hidden="true" className="px-1.5 text-xs font-bold text-muted-foreground">
                    {viewsText.moreEntries(list.length - DAY_TITLES)}
                  </li>
                )}
              </ul>
            </div>
          );
        })}
      </div>

      {chosen && (
        <section aria-label={formatCalendarDay(chosen)} className="flex flex-col gap-2">
          <h4 className="text-[15px] font-extrabold">{formatCalendarDay(chosen)}</h4>
          {chosenEntries.length === 0 ? (
            <p className="text-sm text-muted-foreground">{viewsText.noEntryThatDay}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {chosenEntries.map((entry) => (
                <li key={entry.id}>
                  <Link
                    to={`/fiches/${entry.id}`}
                    className="flex min-h-11 items-center rounded-lg px-3 font-bold hover:bg-secondary"
                  >
                    {entry.title.trim() || common.untitled}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {undated > 0 && <p className="text-sm text-muted-foreground">{viewsText.undated(undated)}</p>}
    </section>
  );
}
