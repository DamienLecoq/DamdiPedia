import { useState } from 'react';
import { Link } from 'react-router';
import { TypeIcon } from '@/components/common';
import type { SpaceEntry } from '@/data/repo';
import {
  cellText,
  coverUrl,
  PICTURE_COVER,
  type ViewColumn,
  type ViewContext,
  type ViewResult,
} from './engine';
import { Cell } from './TableView';

/** At most this many lines under the title of a card: the grid stays light. */
const CARD_LINES = 4;

/**
 * A gallery view (spec 3, the grid of covers): one card per entry, covered by a picture when a
 * field or a file added to it gives one, with the title and a few values.
 */
export function GalleryView({
  result,
  columns,
  cover,
  pictures,
  context,
}: {
  result: ViewResult;
  /** The columns shown, the title first. */
  columns: ViewColumn[];
  cover: ViewColumn | null;
  /** The first picture added to each entry that has one. */
  pictures: Readonly<Record<string, string>>;
  context: ViewContext;
}) {
  const lines = columns.filter((column) => column.key !== '$title' && column.key !== cover?.key);
  return (
    <div className="flex flex-col gap-6">
      {result.groups.map((group) => (
        <section
          key={group.key}
          aria-label={result.grouped ? group.label : undefined}
          className="flex flex-col gap-3"
        >
          {result.grouped && (
            <h3 className="text-[15px] font-extrabold">
              {group.label}{' '}
              <span className="font-bold text-muted-foreground">
                · {group.total ?? group.entries.length}
              </span>
            </h3>
          )}
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {group.entries.map((entry) => (
              <li key={entry.id}>
                <EntryCard
                  entry={entry}
                  lines={lines}
                  cover={cover}
                  picture={pictures[entry.id] ?? null}
                  context={context}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function EntryCard({
  entry,
  lines,
  cover,
  picture: added,
  context,
}: {
  entry: SpaceEntry;
  lines: ViewColumn[];
  cover: ViewColumn | null;
  /** The first picture added to the entry. */
  picture: string | null;
  context: ViewContext;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  // The field chosen gives the cover; without a value, the picture added to the entry does.
  const fromField = cover?.def ? coverUrl(cover.def, entry.fields[cover.def.key]) : null;
  const picture = cover?.key === PICTURE_COVER || cover?.def ? (fromField ?? added) : null;
  const values = lines.flatMap((column) => {
    const text = cellText(entry, column, context);
    return text === null ? [] : [{ column, text }];
  });
  const title = cellText(entry, { key: '$title', label: '', def: null }, context);

  return (
    <Link
      to={`/fiches/${entry.id}`}
      className="flex h-full flex-col overflow-hidden rounded-2xl border-2 border-border bg-card hover:border-primary"
    >
      {cover && (
        <div className="flex aspect-video items-center justify-center bg-secondary">
          {picture && broken !== picture ? (
            <img
              src={picture}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setBroken(picture)}
              className="size-full object-cover"
            />
          ) : (
            <TypeIcon
              icon={context.types.get(entry.type_id)?.icon ?? null}
              className="size-10 text-muted-foreground"
            />
          )}
        </div>
      )}
      <div className="flex flex-col gap-2 p-4">
        <p className="line-clamp-2 text-base font-extrabold break-words">{title}</p>
        {values.length > 0 && (
          <dl className="flex flex-col gap-0.5 text-sm">
            {values.slice(0, CARD_LINES).map(({ column, text }) => (
              <div key={column.key} className="flex min-w-0 gap-1.5">
                <dt className="shrink-0 text-muted-foreground">{column.label} :</dt>
                <dd className="truncate font-bold text-sidebar-foreground">
                  {column.def?.kind === 'rating20' ? (
                    <Cell entry={entry} column={column} context={context} />
                  ) : (
                    text
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </Link>
  );
}
