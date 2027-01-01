import { recapOfDays, type EntryType, type Space } from '@damdipedia/shared';
import { ArrowDown } from 'lucide-react';
import { useMemo } from 'react';
import { LoadError } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useGoals } from '@/data/queries';
import { cn } from '@/lib/utils';
import { calendarText } from '@/texts/calendar';
import { PeriodHeader } from './PeriodHeader';
import { Recap } from './Recap';
import { useCalendarDays } from './useCalendarDays';
import { GOALS_HASH, goalsOfYear } from './year-goals';
import { YearGoals } from './YearGoals';
import { YearGrid } from './YearGrid';

/**
 * A year: its days at a glance, coloured by their mark, and its recap (step 14, lot 2); beside them,
 * or between them on a narrow screen, what the user would like to do in it (step 15).
 */
export function YearView({
  year,
  today,
  spaces,
  types,
  onYear,
  onMonth,
  onDay,
}: {
  year: string;
  today: string;
  spaces: Map<string, Space>;
  types: Map<string, EntryType>;
  onYear: (year: string) => void;
  onMonth: (month: string) => void;
  onDay: (day: string) => void;
}) {
  // Without the texts of the sessions: nothing here shows them.
  const { days, error, refetch } = useCalendarDays(`${year}-01-01`, `${year}-12-31`, {
    texts: false,
  });
  const held = useMemo(() => (days ? [...days.values()] : null), [days]);
  const reached = useMemo(
    () => new Map(recapOfDays(held ?? []).goals.map(({ entry, day }) => [entry.id, day])),
    [held],
  );
  const beside = (count: number) => String(Number(year) + count).padStart(4, '0');
  // Goals are written for this year or a later one; one gone by shows those it had.
  const thisYear = Number(today.slice(0, 4));
  const goals = useGoals();
  const wished =
    Number(year) >= thisYear || goalsOfYear(goals.data ?? [], Number(year), reached).length > 0;

  return (
    <div
      className={cn(
        'grid grid-cols-[minmax(0,1fr)] gap-7',
        // The recap goes under the months, however long the goals beside them are.
        wished && 'xl:grid-cols-[minmax(0,1fr)_380px] xl:grid-rows-[auto_1fr] xl:items-start',
      )}
    >
      <section aria-labelledby="calendar-period" className="flex flex-col gap-4">
        <PeriodHeader
          id="calendar-period"
          title={year}
          days={held}
          empty={calendarText.emptyYear}
          previous={calendarText.previousYear}
          next={calendarText.nextYear}
          onPrevious={() => onYear(beside(-1))}
          onNext={() => onYear(beside(1))}
        >
          {wished && (
            // On a narrow screen, the goals are under the twelve months.
            <Button
              variant="ghost"
              size="sm"
              className="gap-1 px-2 xl:hidden"
              onClick={() => document.querySelector(GOALS_HASH)?.scrollIntoView({ block: 'start' })}
            >
              {calendarText.toGoals}
              <ArrowDown aria-hidden="true" className="size-4" />
            </Button>
          )}
        </PeriodHeader>
        {!days && error && <LoadError error={error} onRetry={refetch} />}
        <YearGrid year={year} today={today} days={days} onMonth={onMonth} onDay={onDay} />
      </section>
      {wished && (
        <div className="xl:col-start-2 xl:row-span-2 xl:row-start-1">
          <YearGoals
            key={year}
            year={Number(year)}
            thisYear={thisYear}
            reached={reached}
            spaces={spaces}
          />
        </div>
      )}
      {held && held.length > 0 && (
        <section
          aria-labelledby="calendar-recap"
          className="@container flex flex-col gap-5 rounded-2xl border-2 border-border bg-card p-5 sm:p-6"
        >
          <h2 id="calendar-recap" className="text-[22px] leading-tight font-extrabold">
            {calendarText.yearRecap}
          </h2>
          {/* Two columns when there is room, each part whole in one of them. */}
          <div className="gap-10 @2xl:columns-2 [&>section]:mb-7 [&>section]:break-inside-avoid">
            <Recap
              key={year}
              days={held}
              spaces={spaces}
              types={types}
              onChooseDay={onDay}
              // All of them are with the goals of the year, above or beside.
              withGoals={false}
            />
          </div>
        </section>
      )}
    </div>
  );
}
