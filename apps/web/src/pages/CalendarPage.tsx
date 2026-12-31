import { emptyDay, formatDuration, totalOfDays, type Day } from '@damdipedia/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { DayPanel } from '@/calendar/DayPanel';
import { MonthGrid } from '@/calendar/MonthGrid';
import { useCalendarDays } from '@/calendar/useCalendarDays';
import { LoadError, Loading, PageTitle } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useSpaces, useTypes } from '@/data/queries';
import { addMonths, calendarDays, dayDate, formatMonth, localDay } from '@/lib/dates';
import { formatDecimal } from '@/lib/numbers';
import { calendarText } from '@/texts/calendar';

function isDay(value: string | null): value is string {
  return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) && localDay(dayDate(value)) === value;
}

/**
 * What the address shows: a day in its month, a month with no day chosen, or, by default, this
 * month with today. Coming back from an entry finds the same day.
 */
function shownPeriod(params: URLSearchParams, today: string) {
  const day = params.get('jour');
  if (isDay(day)) return { month: day.slice(0, 7), chosen: day };
  const month = params.get('mois');
  if (isDay(`${month}-01`)) return { month: `${month}`, chosen: null };
  return { month: today.slice(0, 7), chosen: today };
}

/** « 12 séances · 14 h 30 · 23 avancées · 3,8 ★ en moyenne ». */
function Totals({ days }: { days: Day[] }) {
  const total = totalOfDays(days);
  const facts = [
    total.sessions > 0 && calendarText.sessions(total.sessions),
    total.minutes > 0 && formatDuration(total.minutes),
    total.advances > 0 && calendarText.advances(total.advances),
  ].filter(Boolean);
  if (total.average === null) return facts.join(' · ') || calendarText.emptyMonth;
  const average = formatDecimal(Math.round(total.average * 10) / 10);
  return (
    <>
      {[...facts, ''].join(' · ')}
      <span className="whitespace-nowrap text-[#ffd37a]">{average} ★</span>
      <span className="max-sm:sr-only"> {calendarText.onAverage}</span>
    </>
  );
}

/**
 * The calendar (spec 7, step 14): the days of a month with what each held, and the day chosen
 * beside them, or under them on a narrow screen: its mark, its words, its sessions, what moved.
 */
export function CalendarPage() {
  const today = localDay();
  const [params, setParams] = useSearchParams();
  const { month, chosen } = shownPeriod(params, today);
  const grid = calendarDays(month);
  const { days, error, refetch, userId } = useCalendarDays(grid[0] ?? '', grid.at(-1) ?? '');
  const spaces = useSpaces();
  const types = useTypes();
  const spaceById = useMemo(
    () => new Map((spaces.data ?? []).map((space) => [space.id, space])),
    [spaces.data],
  );
  const typeById = useMemo(
    () => new Map((types.data ?? []).map((type) => [type.id, type])),
    [types.data],
  );

  // The day chosen or the month is where one is, not a page of its own: « Retour » leaves.
  const show = (next: Record<string, string>) => setParams(next, { replace: true });
  const showMonth = (next: string) => show(next === today.slice(0, 7) ? {} : { mois: next });

  let panel;
  if (!chosen) panel = <p className="text-muted-foreground">{calendarText.chooseDay}</p>;
  else if (days) {
    panel = (
      <DayPanel
        key={chosen}
        at={days.get(chosen) ?? emptyDay(chosen)}
        future={chosen > today}
        userId={userId}
        types={typeById}
        spaces={spaceById}
      />
    );
  } else if (error) panel = <LoadError error={error} onRetry={refetch} />;
  else panel = <Loading />;

  return (
    <div data-wide className="flex flex-col gap-7">
      <PageTitle>{calendarText.title}</PageTitle>
      <div className="flex flex-col gap-7 lg:flex-row lg:items-start">
        <section aria-labelledby="calendar-month" className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-x-1">
            <h2 id="calendar-month" className="text-lg font-extrabold sm:text-[22px]">
              {formatMonth(month)}
            </h2>
            <div className="ml-auto flex items-center">
              {chosen !== today && (
                <Button variant="ghost" size="sm" className="px-2" onClick={() => show({})}>
                  {calendarText.today}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="w-10 sm:w-11"
                aria-label={calendarText.previousMonth}
                onClick={() => showMonth(addMonths(month, -1))}
              >
                <ChevronLeft aria-hidden="true" className="size-5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="w-10 sm:w-11"
                aria-label={calendarText.nextMonth}
                onClick={() => showMonth(addMonths(month, 1))}
              >
                <ChevronRight aria-hidden="true" className="size-5" />
              </Button>
            </div>
            <p className="min-h-6 basis-full text-[15px] font-bold text-muted-foreground sm:text-base">
              {days && (
                <Totals days={[...days.values()].filter((at) => at.day.startsWith(month))} />
              )}
            </p>
          </div>
          <MonthGrid
            month={month}
            today={today}
            chosen={chosen}
            days={days}
            spaces={spaceById}
            onChoose={(day) => show(day === today ? {} : { jour: day })}
          />
        </section>
        <section
          aria-label={calendarText.dayPanel}
          className="flex flex-col gap-6 rounded-2xl border-2 border-border bg-card p-5 lg:sticky lg:top-10 lg:max-h-[calc(100vh-5rem)] lg:w-[340px] lg:shrink-0 lg:overflow-y-auto xl:w-[380px]"
        >
          {panel}
        </section>
      </div>
    </div>
  );
}
