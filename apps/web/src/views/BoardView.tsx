import { withFieldValue, type FieldDef } from '@damdipedia/shared';
import { useState, type DragEvent } from 'react';
import { Link } from 'react-router';
import { useUserId } from '@/auth/auth-context';
import type { SpaceEntry } from '@/data/repo';
import { keepFields } from '@/entry/kept-edits';
import { KeptHere } from '@/entry/KeptHere';
import { cn } from '@/lib/utils';
import { viewsText } from '@/texts/views';
import { cellText, ENTRY_DRAG_TYPE, type ViewColumn, type ViewContext } from './engine';
import { MoveMenu } from './MoveMenu';
import { Cell } from './TableView';

/** The column of the entries whose field is empty. */
const EMPTY = '';
/** At most this many values under the title of a card. */
const CARD_LINES = 3;

interface BoardColumn {
  key: string;
  label: string;
  entries: SpaceEntry[];
}

/**
 * A columns view (spec 10.1, annex A4): one column per option of a "Statut" or "Choix" field, in
 * the order of its options, then the entries left empty. A card dragged to another column, or
 * sent there from its "Déplacer" menu, changes that field of its entry: kept on this device first,
 * then sent, without a network too (step 13).
 */
export function BoardView({
  name,
  entries,
  field,
  columns,
  context,
}: {
  name: string;
  /** The entries of the view, in its order. */
  entries: SpaceEntry[];
  field: FieldDef;
  /** The columns shown, the title first. */
  columns: ViewColumn[];
  context: ViewContext;
}) {
  const userId = useUserId();
  const [over, setOver] = useState<string | null>(null);
  const lines = columns.filter((column) => column.key !== '$title' && column.key !== field.key);

  const options = field.options ?? [];
  const valueOf = (entry: SpaceEntry) => {
    const raw = entry.fields[field.key];
    return typeof raw === 'string' && options.some((option) => option.value === raw) ? raw : EMPTY;
  };
  const board: BoardColumn[] = options.map((option) => ({
    key: option.value,
    label: option.label,
    entries: entries.filter((entry) => valueOf(entry) === option.value),
  }));
  const empty = entries.filter((entry) => valueOf(entry) === EMPTY);
  if (empty.length > 0) board.push({ key: EMPTY, label: viewsText.emptyGroup, entries: empty });

  function move(entry: SpaceEntry, to: string) {
    if (valueOf(entry) === to) return;
    const value = to === EMPTY ? undefined : to;
    keepFields(userId, entry, withFieldValue(entry.fields, field.key, value));
  }

  function drop(event: DragEvent, to: string) {
    event.preventDefault();
    setOver(null);
    const id = event.dataTransfer.getData(ENTRY_DRAG_TYPE);
    const entry = entries.find((candidate) => candidate.id === id);
    if (entry) move(entry, to);
  }

  return (
    <div className="flex flex-col gap-3">
      <KeptHere edit={(one) => entries.some((entry) => entry.id === one.entryId)} />
      <div
        role="group"
        aria-label={viewsText.board(name)}
        className="flex items-start gap-3 overflow-x-auto pb-2 max-sm:snap-x max-sm:snap-mandatory"
      >
        {board.map((column) => (
          <section
            key={column.key}
            aria-label={viewsText.column(column.label, column.entries.length)}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes(ENTRY_DRAG_TYPE)) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              setOver(column.key);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
            }}
            onDrop={(event) => drop(event, column.key)}
            className={cn(
              'flex w-72 max-w-[82vw] shrink-0 snap-start flex-col gap-2 rounded-2xl border-2 bg-sidebar p-3',
              over === column.key ? 'border-primary' : 'border-border',
            )}
          >
            <h3 className="px-1 text-[15px] font-extrabold">
              {column.label}{' '}
              <span className="font-bold text-muted-foreground">· {column.entries.length}</span>
            </h3>
            <ul className="flex min-h-16 flex-col gap-2">
              {column.entries.map((entry) => (
                <li key={entry.id}>
                  <BoardCard
                    entry={entry}
                    lines={lines}
                    context={context}
                    choices={board
                      .filter((other) => other.key !== column.key)
                      .map((other) => ({
                        key: other.key,
                        label: viewsText.moveTo(other.label),
                        onSelect: () => move(entry, other.key),
                      }))}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function BoardCard({
  entry,
  lines,
  context,
  choices,
}: {
  entry: SpaceEntry;
  lines: ViewColumn[];
  context: ViewContext;
  choices: { key: string; label: string; onSelect: () => void }[];
}) {
  const title = cellText(entry, { key: '$title', label: '', def: null }, context) ?? '';
  const values = lines
    .filter((column) => cellText(entry, column, context) !== null)
    .slice(0, CARD_LINES);
  return (
    <div
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(ENTRY_DRAG_TYPE, entry.id);
        event.dataTransfer.effectAllowed = 'move';
      }}
      className="flex cursor-grab items-start gap-2 rounded-xl border-2 border-border bg-card p-3 select-none hover:border-primary active:cursor-grabbing"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Link
          to={`/fiches/${entry.id}`}
          draggable={false}
          className="line-clamp-2 font-extrabold break-words underline-offset-4 hover:underline"
        >
          {title}
        </Link>
        {values.length > 0 && (
          <dl className="flex flex-col gap-1 text-sm">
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
      </div>
      <MoveMenu title={title} choices={choices} />
    </div>
  );
}
