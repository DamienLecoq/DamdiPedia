import { dayDate } from '@/lib/dates';
import { dashboardsText } from '@/texts/dashboards';

const shortMonth = new Intl.DateTimeFormat('fr-FR', { month: 'short' });
const longMonth = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });

/**
 * One figure, month by month, as bars: one hue, thin bars rounded at the top and anchored to the
 * baseline, a gap between them. Hovering a month shows its value; the current month's value is
 * written above it. A table says the same for screen readers.
 */
export function MonthlyChart({
  title,
  months,
  format,
}: {
  title: string;
  months: Array<{ month: string; value: number }>;
  format: (value: number) => string;
}) {
  const max = Math.max(0, ...months.map((item) => item.value));
  const last = months.length - 1;
  return (
    <div className="mt-auto flex flex-col gap-1.5">
      <div aria-hidden="true" className="flex h-28 items-end gap-0.5 border-b-2 border-border">
        {months.map((item, index) => {
          const height = max > 0 ? Math.max((item.value / max) * 100, item.value > 0 ? 3 : 0) : 0;
          return (
            <div
              key={item.month}
              className="group relative flex h-full flex-1 flex-col items-center justify-end"
            >
              <span
                className={
                  index === last
                    ? 'mb-0.5 text-[11px] font-extrabold whitespace-nowrap text-sidebar-foreground'
                    : 'pointer-events-none absolute -top-1 z-10 hidden rounded-md bg-popover px-1.5 py-0.5 text-[11px] font-extrabold whitespace-nowrap text-popover-foreground shadow group-hover:block'
                }
              >
                {format(item.value)}
              </span>
              <div
                className="w-full max-w-6 rounded-t-[4px] bg-primary group-hover:bg-primary/80"
                style={{ height: `${height}%` }}
              />
            </div>
          );
        })}
      </div>
      <div aria-hidden="true" className="flex gap-0.5">
        {months.map((item) => (
          <span
            key={item.month}
            className="flex-1 truncate text-center text-[11px] text-muted-foreground"
          >
            {shortMonth.format(dayDate(`${item.month}-01`)).replace('.', '')}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>{dashboardsText.chartTable(title)}</caption>
        <thead>
          <tr>
            <th scope="col">{dashboardsText.month}</th>
            <th scope="col">{dashboardsText.value}</th>
          </tr>
        </thead>
        <tbody>
          {months.map((item) => (
            <tr key={item.month}>
              <th scope="row">{longMonth.format(dayDate(`${item.month}-01`))}</th>
              <td>{format(item.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
