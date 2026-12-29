import { isHttpUrl, readFieldValue, type ViewSort } from '@damdipedia/shared';
import { ArrowDown, ArrowUp, Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { TypeIcon } from '@/components/common';
import { Stars } from '@/components/Stars';
import type { SpaceEntry } from '@/data/repo';
import { usePhone } from '@/lib/use-phone';
import { cn } from '@/lib/utils';
import { librarianText } from '@/texts/capture';
import { viewsText } from '@/texts/views';
import { cellText, type ViewColumn, type ViewContext, type ViewResult } from './engine';

/** At most this many values under the title of an entry, in the list of a phone. */
const LIST_LINES = 4;

/**
 * A table view (spec 3): one row per entry, one column per field shown. A click on a column header
 * sorts by it, increasing, then decreasing, then back to the view's default. On a phone, where a
 * table only shows its first two columns, the entries are listed instead, each with its values.
 */
export function TableView({
  name,
  result,
  columns,
  sort,
  context,
  onSort,
}: {
  name: string;
  result: ViewResult;
  columns: ViewColumn[];
  sort: ViewSort | null;
  context: ViewContext;
  onSort: (key: string) => void;
}) {
  const phone = usePhone();
  if (phone) return <EntryList name={name} result={result} columns={columns} context={context} />;
  return (
    <div className="relative overflow-x-auto rounded-2xl border-2 border-border bg-card">
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">{viewsText.table(name)}</caption>
        <thead>
          <tr>
            {columns.map((column) => {
              const sorted = sort?.key === column.key ? sort.dir : null;
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={
                    sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined
                  }
                  className="border-b-2 border-border px-4 py-2 whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => onSort(column.key)}
                    aria-label={viewsText.sortColumn(column.label)}
                    className={cn(
                      'inline-flex min-h-9 items-center gap-1 rounded-lg text-xs font-extrabold tracking-[0.8px] uppercase hover:text-foreground',
                      sorted ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {column.label}
                    {sorted === 'asc' && <ArrowUp aria-hidden="true" className="size-3.5" />}
                    {sorted === 'desc' && <ArrowDown aria-hidden="true" className="size-3.5" />}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        {result.groups.map((group) => (
          <tbody key={group.key}>
            {result.grouped && (
              <tr>
                <th
                  colSpan={columns.length}
                  scope="colgroup"
                  className="border-b-2 border-border bg-secondary/40 px-4 py-2 text-left text-[15px] font-extrabold"
                >
                  {group.label}{' '}
                  <span className="font-bold text-muted-foreground">
                    · {group.total ?? group.entries.length}
                  </span>
                </th>
              </tr>
            )}
            {group.entries.map((entry) => (
              <tr key={entry.id} className="border-b-2 border-border last:border-b-0">
                {columns.map((column) =>
                  column.key === '$title' ? (
                    <th key={column.key} scope="row" className="px-2 py-1 text-left">
                      <Link
                        to={`/fiches/${entry.id}`}
                        className="flex min-h-11 max-w-[22rem] min-w-[11rem] items-center gap-2 rounded-xl px-2 hover:bg-secondary"
                      >
                        <TypeIcon
                          icon={context.types.get(entry.type_id)?.icon ?? null}
                          className="size-5 shrink-0 text-muted-foreground"
                        />
                        <span className="truncate font-extrabold">
                          {cellText(entry, column, context)}
                        </span>
                      </Link>
                    </th>
                  ) : (
                    <td key={column.key} className="px-4 py-2 align-middle">
                      <Cell entry={entry} column={column} context={context} />
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

/** The table of a phone: one card per entry, its title then its values, in the view's order. */
function EntryList({
  name,
  result,
  columns,
  context,
}: {
  name: string;
  result: ViewResult;
  columns: ViewColumn[];
  context: ViewContext;
}) {
  const title = columns.find((column) => column.key === '$title');
  const lines = columns.filter((column) => column.key !== '$title');
  return (
    <div role="group" aria-label={viewsText.table(name)} className="flex flex-col gap-4">
      {result.groups.map((group) => (
        <section key={group.key} className="flex flex-col gap-2">
          {result.grouped && (
            <h3 className="px-1 text-[15px] font-extrabold">
              {group.label}{' '}
              <span className="font-bold text-muted-foreground">
                · {group.total ?? group.entries.length}
              </span>
            </h3>
          )}
          <ul className="flex flex-col gap-2">
            {group.entries.map((entry) => {
              const values = lines
                .filter((column) => cellText(entry, column, context) !== null)
                .slice(0, LIST_LINES);
              return (
                <li
                  key={entry.id}
                  className="flex flex-col gap-1.5 rounded-2xl border-2 border-border bg-card p-3"
                >
                  <Link
                    to={`/fiches/${entry.id}`}
                    className="-m-1 flex min-h-11 items-center gap-2 rounded-xl p-1 active:bg-secondary"
                  >
                    <TypeIcon
                      icon={context.types.get(entry.type_id)?.icon ?? null}
                      className="size-5 shrink-0 text-muted-foreground"
                    />
                    <span className="min-w-0 font-extrabold break-words">
                      {title ? cellText(entry, title, context) : null}
                    </span>
                  </Link>
                  {values.length > 0 && (
                    <dl className="flex flex-col gap-1.5 text-sm">
                      {values.map((column) => (
                        <div key={column.key} className="flex min-w-0 items-center gap-1.5">
                          <dt className="shrink-0 text-muted-foreground">{column.label} :</dt>
                          <dd className="min-w-0 truncate font-bold text-sidebar-foreground">
                            <Cell entry={entry} column={column} context={context} />
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Pill({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full border-2 border-border-strong px-2.5 py-0.5 text-[13px] font-extrabold whitespace-nowrap text-sidebar-foreground">
      {children}
    </span>
  );
}

/** A value as the table shows it: choices as pills, a box as a tick, links that open. */
export function Cell({
  entry,
  column,
  context,
}: {
  entry: SpaceEntry;
  column: ViewColumn;
  context: ViewContext;
}) {
  const { def } = column;
  const text = cellText(entry, column, context);
  if (!def) return <span className="whitespace-nowrap text-muted-foreground">{text}</span>;
  const value = readFieldValue(def, entry.fields[def.key]);

  if (def.kind === 'checkbox') {
    return value === true ? (
      <>
        <Check aria-hidden="true" className="size-5 text-accent-foreground" />
        <span className="sr-only">{librarianText.yes}</span>
      </>
    ) : (
      <span className="sr-only">{librarianText.no}</span>
    );
  }
  if (text === null) return null;
  if (def.kind === 'rating20' && typeof value === 'number') return <Stars value={value} />;
  if (def.kind === 'select' || def.kind === 'status') return <Pill>{text}</Pill>;
  if (def.kind === 'multi_select' && Array.isArray(value)) {
    const labels = value.map(
      (option) => def.options?.find((candidate) => candidate.value === option)?.label ?? option,
    );
    return (
      <span className="flex gap-1">
        {labels.map((label) => (
          <Pill key={label}>{label}</Pill>
        ))}
      </span>
    );
  }
  if (def.kind === 'entry_ref' && typeof value === 'string') {
    return (
      <Link
        to={`/fiches/${value}`}
        className="font-bold whitespace-nowrap text-info underline-offset-4 hover:underline"
      >
        {text}
      </Link>
    );
  }
  if (typeof value === 'string' && isHttpUrl(value)) {
    return (
      <a
        href={value}
        target="_blank"
        rel="noreferrer noopener"
        className="block max-w-56 truncate font-bold text-info underline-offset-4 hover:underline"
      >
        {new URL(value).hostname.replace(/^www\./, '')}
      </a>
    );
  }
  if (def.kind === 'long_text') {
    return <span className="line-clamp-2 max-w-xs min-w-48 text-sm">{text}</span>;
  }
  return <span className="whitespace-nowrap">{text}</span>;
}
