import { emptyDay, type EntryType, type Space } from '@damdipedia/shared';
import { ChevronLeft } from 'lucide-react';
import { useMemo } from 'react';
import { LoadError, Loading } from '@/components/common';
import { Button } from '@/components/ui/button';
import { addMonths, calendarDays, formatMonth } from '@/lib/dates';
import { calendarText } from '@/texts/calendar';
import { DayPanel } from './DayPanel';
import { MonthGrid } from './MonthGrid';
import { PeriodHeader } from './PeriodHeader';
import { Recap } from './Recap';
import { useCalendarDays } from './useCalendarDays';

/**
 * A month: its days with what each held and, beside them, or under them on a narrow screen, the
 * day chosen or, when none is, the recap of the month.
 */
export function MonthView({
  month,
  chosen,
  today,
  spaces,
  types,
  onMonth,
  onDay,
  onRecap,
}: {
  month: string;
  chosen: string | null;
  today: string;
  spaces: Map<string, Space>;
  types: Map<string, EntryType>;
  onMonth: (month: string) => void;
  onDay: (day: string) => void;
  /** This month, with no day chosen. */
  onRecap: () => void;
}) {
  const grid = calendarDays(month);
  const { days, error, refetch, userId } = useCalendarDays(grid[0] ?? '', grid.at(-1) ?? '');
  const inMonth = useMemo(
    () => (days ? [...days.values()].filter((at) => at.day.startsWith(month)) : null),
    [days, month],
  );

  let panel;
  if (!days || !inMonth) {
    panel = error ? <LoadError error={error} onRetry={refetch} /> : <Loading />;
  } else if (chosen) {
    panel = (
      <DayPanel
        key={chosen}
        at={days.get(chosen) ?? emptyDay(chosen)}
        future={chosen > today}
        userId={userId}
        types={types}
        spaces={spaces}
      />
    );
  } else {
    panel = (
      <>
        <h2 className="text-[22px] leading-tight font-extrabold">{calendarText.monthRecap}</h2>
        {inMonth.length === 0 ? (
          <p className="text-muted-foreground">{calendarText.chooseDay}</p>
        ) : (
          <Recap key={month} days={inMonth} spaces={spaces} types={types} onChooseDay={onDay} />
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-7 lg:flex-row lg:items-start">
      <section aria-labelledby="calendar-period" className="flex min-w-0 flex-1 flex-col gap-4">
        <PeriodHeader
          id="calendar-period"
          title={formatMonth(month)}
          days={inMonth}
          empty={calendarText.emptyMonth}
          previous={calendarText.previousMonth}
          next={calendarText.nextMonth}
          onPrevious={() => onMonth(addMonths(month, -1))}
          onNext={() => onMonth(addMonths(month, 1))}
        >
          {chosen !== today && (
            <Button variant="ghost" size="sm" className="px-2" onClick={() => onDay(today)}>
              {calendarText.today}
            </Button>
          )}
        </PeriodHeader>
        <MonthGrid
          month={month}
          today={today}
          chosen={chosen}
          days={days}
          spaces={spaces}
          onChoose={onDay}
        />
      </section>
      <section
        aria-label={chosen ? calendarText.dayPanel : calendarText.monthRecap}
        className="flex flex-col gap-6 rounded-2xl border-2 border-border bg-card p-5 lg:sticky lg:top-10 lg:max-h-[calc(100vh-5rem)] lg:w-[340px] lg:shrink-0 lg:overflow-y-auto xl:w-[380px]"
      >
        {chosen && (
          <button
            type="button"
            onClick={onRecap}
            className="-mb-4 -ml-1 inline-flex items-center gap-1 self-start text-[15px] font-extrabold text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft aria-hidden="true" className="size-5" />
            {calendarText.monthRecap}
          </button>
        )}
        {panel}
      </section>
    </div>
  );
}
