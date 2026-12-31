import type { DayEntry, EntryType } from '@damdipedia/shared';
import { Fragment, useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { TypeIcon } from '@/components/common';
import { Button } from '@/components/ui/button';
import { calendarText } from '@/texts/calendar';
import { common } from '@/texts/common';

/** The pieces shared by the recap of a day and the one of a month or a year. */

const SHOWN = 5;

/** A titled part of a recap. */
export function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h3 id={id} className="text-[17px] font-extrabold">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** The first items of a list, the others on demand: a day may add a hundred entries, a year more. */
export function ShortList<Item>({
  items,
  keyOf,
  inOrder,
  children,
}: {
  /** The ones to show first come first. */
  items: readonly Item[];
  keyOf: (item: Item) => string;
  /** The order they read in, when it is another one. */
  inOrder?: (a: Item, b: Item) => number;
  children: (item: Item) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  // One more line would take the place of the button.
  const shown = all || items.length <= SHOWN + 1 ? items : items.slice(0, SHOWN);
  return (
    <>
      <ul className="flex flex-col gap-2.5">
        {(inOrder ? [...shown].sort(inOrder) : shown).map((item) => (
          <li key={keyOf(item)}>{children(item)}</li>
        ))}
      </ul>
      {shown.length < items.length && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setAll(true)}>
          {calendarText.showOthers(items.length - shown.length)}
        </Button>
      )}
    </>
  );
}

/** Where an entry opens: a skill in its space, the others on their page. */
function pathOf(entry: DayEntry, type: EntryType | undefined): string {
  const space = entry.space_ids[0];
  return type?.system_kind === 'skill' && space
    ? `/espaces/${space}?competence=${entry.id}`
    : `/fiches/${entry.id}`;
}

function titleOf(entry: DayEntry): string {
  return entry.title.trim() || common.untitled;
}

/** An entry by its title, with the icon of its type and what is said of it under. */
export function EntryLine({
  entry,
  types,
  children,
}: {
  entry: DayEntry;
  types: Map<string, EntryType>;
  children?: ReactNode;
}) {
  const type = types.get(entry.type_id);
  return (
    <div className="flex min-w-0 gap-2.5">
      <TypeIcon
        icon={type?.icon ?? null}
        className="mt-0.5 size-5 shrink-0 text-muted-foreground"
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <Link to={pathOf(entry, type)} className="font-bold break-words hover:underline">
          {titleOf(entry)}
        </Link>
        {children}
      </div>
    </div>
  );
}

/** Entries one after the other, each a link: « Hades, Celeste et 8 autres ». */
export function EntryNames({
  entries,
  types,
}: {
  entries: readonly DayEntry[];
  types: Map<string, EntryType>;
}) {
  const [all, setAll] = useState(false);
  const shown = all || entries.length <= SHOWN + 1 ? entries : entries.slice(0, SHOWN);
  return (
    <p className="text-sm break-words text-muted-foreground">
      {shown.map((entry, index) => (
        <Fragment key={entry.id}>
          {index > 0 && ', '}
          <Link
            to={pathOf(entry, types.get(entry.type_id))}
            className="text-foreground hover:underline"
          >
            {titleOf(entry)}
          </Link>
        </Fragment>
      ))}
      {shown.length < entries.length && (
        <>
          {' '}
          <button
            type="button"
            className="rounded font-bold text-primary hover:underline"
            onClick={() => setAll(true)}
          >
            {calendarText.andOthers(entries.length - shown.length)}
          </button>
        </>
      )}
    </p>
  );
}
