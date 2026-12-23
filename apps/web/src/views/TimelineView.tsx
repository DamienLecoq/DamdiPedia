import { Link } from 'react-router';
import { TypeIcon } from '@/components/common';
import type { SpaceEntry } from '@/data/repo';
import { formatMonth, formatWeekDay } from '@/lib/dates';
import { viewsText } from '@/texts/views';
import { cellText, entriesByDay, type ViewColumn, type ViewContext } from './engine';

/** At most this many values under the title of an entry: the timeline stays light. */
const ENTRY_LINES = 3;

/**
 * A timeline view (spec 3): the entries in the order of a date, month by month, each day marked on
 * a line. Entries without that date are counted under it.
 */
export function TimelineView({
  name,
  entries,
  date,
  columns,
  newestFirst,
  context,
}: {
  name: string;
  entries: SpaceEntry[];
  /** The date that places each entry. */
  date: ViewColumn;
  /** The columns shown, the title first. */
  columns: ViewColumn[];
  newestFirst: boolean;
  context: ViewContext;
}) {
  const { days, undated } = entriesByDay(entries, date, newestFirst);
  const months: Array<{ month: string; days: typeof days }> = [];
  for (const day of days) {
    const month = day.day.slice(0, 7);
    const last = months.at(-1);
    if (last?.month === month) last.days.push(day);
    else months.push({ month, days: [day] });
  }
  const lines = columns.filter((column) => column.key !== '$title' && column.key !== date.key);

  return (
    <section aria-label={viewsText.timeline(name)} className="flex flex-col gap-6">
      {months.map(({ month, days: monthDays }) => (
        <section key={month} aria-label={formatMonth(month)} className="flex flex-col gap-3">
          <h3 className="text-[15px] font-extrabold">{formatMonth(month)}</h3>
          <ol className="ml-1.5 flex flex-col gap-5 border-l-2 border-border pl-5">
            {monthDays.map(({ day, entries: dayEntries }) => (
              <li key={day} className="relative flex flex-col gap-2">
                <span
                  aria-hidden="true"
                  className="absolute top-1 -left-[27px] size-3 rounded-full bg-primary ring-4 ring-background"
                />
                <p className="text-sm font-extrabold text-muted-foreground">{formatWeekDay(day)}</p>
                <ul className="flex flex-col gap-2">
                  {dayEntries.map((entry) => (
                    <li key={entry.id}>
                      <TimelineEntry entry={entry} lines={lines} context={context} />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {undated > 0 && <p className="text-sm text-muted-foreground">{viewsText.undated(undated)}</p>}
    </section>
  );
}

function TimelineEntry({
  entry,
  lines,
  context,
}: {
  entry: SpaceEntry;
  lines: ViewColumn[];
  context: ViewContext;
}) {
  const title = cellText(entry, { key: '$title', label: '', def: null }, context);
  const values = lines.flatMap((column) => {
    const text = cellText(entry, column, context);
    return text === null ? [] : [`${column.label} : ${text}`];
  });
  return (
    <Link
      to={`/fiches/${entry.id}`}
      className="flex max-w-2xl items-start gap-3 rounded-xl border-2 border-border bg-card px-4 py-3 hover:border-primary"
    >
      <TypeIcon
        icon={context.types.get(entry.type_id)?.icon ?? null}
        className="mt-0.5 size-[18px] shrink-0 text-muted-foreground"
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-extrabold break-words">{title}</span>
        {values.length > 0 && (
          <span className="truncate text-sm text-muted-foreground">
            {values.slice(0, ENTRY_LINES).join(' · ')}
          </span>
        )}
      </span>
    </Link>
  );
}
