import type { EntryType, Space } from '@damdipedia/shared';
import { useMemo } from 'react';
import { LoadError } from '@/components/common';
import { calendarText } from '@/texts/calendar';
import { PeriodHeader } from './PeriodHeader';
import { Recap } from './Recap';
import { useCalendarDays } from './useCalendarDays';
import { YearGrid } from './YearGrid';

/** A year: its days at a glance, coloured by their mark, then its recap (step 14, lot 2). */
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
  const beside = (count: number) => String(Number(year) + count).padStart(4, '0');

  return (
    <>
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
        />
        {!days && error && <LoadError error={error} onRetry={refetch} />}
        <YearGrid year={year} today={today} days={days} onMonth={onMonth} onDay={onDay} />
      </section>
      {held && held.length > 0 && (
        <section
          aria-labelledby="calendar-recap"
          className="flex flex-col gap-5 rounded-2xl border-2 border-border bg-card p-5 sm:p-6"
        >
          <h2 id="calendar-recap" className="text-[22px] leading-tight font-extrabold">
            {calendarText.yearRecap}
          </h2>
          {/* Two columns when there is room, each part whole in one of them. */}
          <div className="gap-10 lg:columns-2 [&>section]:mb-7 [&>section]:break-inside-avoid">
            <Recap key={year} days={held} spaces={spaces} types={types} onChooseDay={onDay} />
          </div>
        </section>
      )}
    </>
  );
}
