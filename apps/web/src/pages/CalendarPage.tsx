import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { MonthView } from '@/calendar/MonthView';
import { YearView } from '@/calendar/YearView';
import { PageTitle } from '@/components/common';
import { Segmented } from '@/components/Segmented';
import { useSpaces, useTypes } from '@/data/queries';
import { dayDate, localDay } from '@/lib/dates';
import { calendarText } from '@/texts/calendar';

function isDay(value: string | null): value is string {
  return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) && localDay(dayDate(value)) === value;
}

type Shown =
  { view: 'month'; month: string; chosen: string | null } | { view: 'year'; year: string };

/**
 * What the address shows: a day in its month, a month with its recap, a year, or, by default, this
 * month with today. Coming back from an entry finds the same day.
 */
function shownPeriod(params: URLSearchParams, today: string): Shown {
  const day = params.get('jour');
  if (isDay(day)) return { view: 'month', month: day.slice(0, 7), chosen: day };
  const month = params.get('mois');
  if (isDay(`${month}-01`)) return { view: 'month', month: `${month}`, chosen: null };
  const year = params.get('annee');
  if (isDay(`${year}-01-01`)) return { view: 'year', year: `${year}` };
  return { view: 'month', month: today.slice(0, 7), chosen: today };
}

/**
 * The calendar (spec 6.8, step 14): what each day held, its mark and its words, by month or by
 * year, with the recap of a day, a month or a year.
 */
export function CalendarPage() {
  const today = localDay();
  const thisMonth = today.slice(0, 7);
  const [params, setParams] = useSearchParams();
  const shown = shownPeriod(params, today);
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

  // The day chosen, the month or the year is where one is, not a page of its own: « Retour » leaves.
  const show = (next: Record<string, string>) => setParams(next, { replace: true });
  const showDay = (day: string) => show(day === today ? {} : { jour: day });
  const showRecap = (month: string) => show({ mois: month });

  function showView(view: Shown['view']) {
    if (view === shown.view) return;
    if (shown.view === 'month') return show({ annee: shown.month.slice(0, 4) });
    // Back to the months: this one, or the one of that year closest to it.
    const { year } = shown;
    if (year === thisMonth.slice(0, 4)) show({});
    else showRecap(`${year}-${year < thisMonth ? '12' : '01'}`);
  }

  return (
    <div data-wide className="flex flex-col gap-7">
      <div className="flex items-center justify-between gap-3">
        <PageTitle className="max-sm:text-[28px]">{calendarText.title}</PageTitle>
        <Segmented
          label={calendarText.display}
          options={[
            { value: 'month', label: calendarText.month },
            { value: 'year', label: calendarText.year },
          ]}
          value={shown.view}
          onChange={showView}
        />
      </div>
      {shown.view === 'month' ? (
        <MonthView
          month={shown.month}
          chosen={shown.chosen}
          today={today}
          spaces={spaceById}
          types={typeById}
          onMonth={showRecap}
          onDay={showDay}
          onRecap={() => showRecap(shown.month)}
        />
      ) : (
        <YearView
          year={shown.year}
          today={today}
          spaces={spaceById}
          types={typeById}
          onYear={(year) => show({ annee: year })}
          onMonth={showRecap}
          onDay={showDay}
        />
      )}
    </div>
  );
}
