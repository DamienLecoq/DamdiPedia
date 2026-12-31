import { formatDuration, totalOfDays, type Day, type DayRating } from '@damdipedia/shared';
import type { MouseEvent } from 'react';
import { calendarDays, dayDate, formatMonthName } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { calendarText } from '@/texts/calendar';
import { dayLabel, monthLabel } from './labels';

/**
 * The marks, from dim to bright: one amber, its steps far enough apart to tell, the dimmest still
 * visible on the background; and the ink that reads on each.
 */
const MARKS: Record<DayRating, { fill: string; ink: string }> = {
  1: { fill: '#634716', ink: '#ffffff' },
  2: { fill: '#8d671d', ink: '#ffffff' },
  3: { fill: '#b78a2c', ink: '#0f1419' },
  4: { fill: '#dbac46', ink: '#0f1419' },
  5: { fill: '#ffd37a', ink: '#0f1419' },
};
/** A day without a mark that held something. */
const HELD = { fill: '#465462', ink: '#ffffff' };

function lookOf(at: Day | undefined) {
  if (!at) return null;
  if (at.rating !== null) return MARKS[at.rating];
  const held = at.sessions.length + at.advances + at.added.length > 0 || at.note.trim() !== '';
  return held ? HELD : null;
}

/**
 * A year at a glance (step 14, lot 2): twelve small months, each day coloured by its mark. A month
 * opens on a click; a day too, with a mouse: a finger is wider than a day.
 */
export function YearGrid({
  year,
  today,
  days,
  onMonth,
  onDay,
}: {
  year: string;
  today: string;
  /** Null until they are read: the months show without what their days held. */
  days: Map<string, Day> | null;
  onMonth: (month: string) => void;
  onDay: (day: string) => void;
}) {
  const months = Array.from(
    { length: 12 },
    (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`,
  );
  return (
    <div className="@container flex flex-col gap-4">
      <ul className="grid grid-cols-3 gap-x-1 gap-y-2 @2xl:grid-cols-4 @4xl:grid-cols-6">
        {months.map((month) => (
          <li key={month}>
            <SmallMonth month={month} today={today} days={days} onMonth={onMonth} onDay={onDay} />
          </li>
        ))}
      </ul>
      <Legend />
    </div>
  );
}

function SmallMonth({
  month,
  today,
  days,
  onMonth,
  onDay,
}: {
  month: string;
  today: string;
  days: Map<string, Day> | null;
  onMonth: (month: string) => void;
  onDay: (day: string) => void;
}) {
  const grid = calendarDays(month);
  const held = grid.flatMap((day) => (day.startsWith(month) ? (days?.get(day) ?? []) : []));
  const { minutes } = totalOfDays(held);

  function choose(event: MouseEvent<HTMLButtonElement>) {
    const day =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-day]')?.dataset.day
        : undefined;
    const touched = (event.nativeEvent as PointerEvent).pointerType === 'touch';
    if (day && !touched) onDay(day);
    else onMonth(month);
  }

  return (
    <button
      type="button"
      aria-label={monthLabel(month, held)}
      onClick={choose}
      className="flex w-full flex-col gap-1.5 rounded-xl p-1.5 text-left hover:bg-card @md:p-2"
    >
      <span className="flex w-full items-baseline justify-between gap-1">
        <span className="truncate text-[13px] font-extrabold @md:text-sm">
          {formatMonthName(month)}
        </span>
        {minutes > 0 && (
          <span className="hidden shrink-0 text-xs font-bold text-muted-foreground @md:inline">
            {formatDuration(minutes)}
          </span>
        )}
      </span>
      <span className="grid w-full grid-cols-7 gap-px @md:gap-0.5">
        {grid.map((day) => {
          if (!day.startsWith(month)) return <span key={day} className="aspect-square" />;
          const at = days?.get(day);
          const look = lookOf(at);
          return (
            <span
              key={day}
              data-day={day}
              title={dayLabel(day, at)}
              className={cn(
                'flex aspect-square items-center justify-center rounded-[3px] text-[10px] font-bold @md:rounded-[4px]',
                look ? 'hover:brightness-110' : 'text-muted-foreground hover:bg-secondary',
                day === today && 'outline-2 outline-primary',
              )}
              style={look ? { backgroundColor: look.fill, color: look.ink } : undefined}
            >
              {/* Too small for a number on a phone: a dim square keeps the place of the day. */}
              <span className="hidden @md:inline">{dayDate(day).getDate()}</span>
              {!look && <span className="size-full rounded-[3px] bg-secondary/60 @md:hidden" />}
            </span>
          );
        })}
      </span>
    </button>
  );
}

function Legend() {
  return (
    <p className="flex flex-wrap items-center gap-x-5 gap-y-1.5 px-2 text-sm text-muted-foreground">
      <span className="flex items-center gap-2">
        <Square fill={HELD.fill} />
        {calendarText.legendHeld}
      </span>
      <span className="flex items-center gap-2">
        <span className="flex gap-0.5">
          {Object.values(MARKS).map(({ fill }) => (
            <Square key={fill} fill={fill} />
          ))}
        </span>
        {calendarText.legendMarks}
      </span>
    </p>
  );
}

function Square({ fill }: { fill: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-3.5 rounded-[4px]"
      style={{ backgroundColor: fill }}
    />
  );
}
