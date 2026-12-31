import { tiersOf, type ViewConfig } from '@damdipedia/shared';
import { useState, type DragEvent } from 'react';
import { Link } from 'react-router';
import { useUserId } from '@/auth/auth-context';
import { LoadError, Loading, TypeIcon } from '@/components/common';
import { useTierPlacements } from '@/data/queries';
import type { SpaceEntry } from '@/data/repo';
import { keepPlaces } from '@/entry/kept-changes';
import { KeptHere } from '@/entry/KeptHere';
import { cn } from '@/lib/utils';
import { viewsText } from '@/texts/views';
import {
  cellText,
  coverUrl,
  ENTRY_DRAG_TYPE,
  PICTURE_COVER,
  type ViewColumn,
  type ViewContext,
} from './engine';
import { MoveMenu, type MoveChoice } from './MoveMenu';
import { placeAt, TIER_COLOR_VALUES, tierRows } from './tiers';

/** Where a dragged card would land: a tier (null: back with the entries not placed), a place. */
interface Target {
  tier: string | null;
  index: number;
}

/**
 * A tier list (spec 10.1, annex A4): tiers S, A, B… from the best, each with its entries in order,
 * then the entries not placed yet. Cards move with the mouse, dropped between two others or at the
 * end of a tier, or from their "Déplacer" menu: kept on this device first, then sent, without a
 * network too (step 13).
 */
export function TierListView({
  view,
  entries,
  cover,
  pictures,
  context,
}: {
  view: { id: string; name: string; config: ViewConfig };
  /** The entries the view shows, in its order. */
  entries: SpaceEntry[];
  cover: ViewColumn | null;
  pictures: Readonly<Record<string, string>>;
  context: ViewContext;
}) {
  const placements = useTierPlacements(view.id);
  const userId = useUserId();
  const [target, setTarget] = useState<Target | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);

  if (placements.isError) {
    return <LoadError error={placements.error} onRetry={() => void placements.refetch()} />;
  }
  if (!placements.data) return <Loading />;

  const saved = placements.data;
  const { rows, unplaced } = tierRows(tiersOf(view.config), entries, saved);
  const idsOf = (tier: string) =>
    rows.find((row) => row.tier.id === tier)?.entries.map((entry) => entry.id) ?? [];
  const tierOf = (entryId: string) =>
    rows.find((row) => row.entries.some((entry) => entry.id === entryId))?.tier.id ?? null;

  function place(entryId: string, tier: string, index: number) {
    const others = idsOf(tier).filter((id) => id !== entryId);
    keepPlaces(userId, view, placeAt(entryId, tier, index, others, saved), []);
  }

  function unplace(entryId: string) {
    if (tierOf(entryId) !== null) keepPlaces(userId, view, [], [entryId]);
  }

  /** A drop at `index` of what the tier shows, the card dragged included. */
  function dropAt(entryId: string, to: Target) {
    if (to.tier === null) {
      unplace(entryId);
      return;
    }
    const shown = idsOf(to.tier);
    const from = shown.indexOf(entryId);
    if (from !== -1 && (to.index === from || to.index === from + 1)) return;
    place(entryId, to.tier, from !== -1 && to.index > from ? to.index - 1 : to.index);
  }

  function over(event: DragEvent, to: Target) {
    if (!event.dataTransfer.types.includes(ENTRY_DRAG_TYPE)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    if (target?.tier !== to.tier || target.index !== to.index) setTarget(to);
  }

  function drop(event: DragEvent, zone: Target) {
    event.preventDefault();
    const id = event.dataTransfer.getData(ENTRY_DRAG_TYPE);
    const to = target?.tier === zone.tier ? target : zone;
    setTarget(null);
    setDragged(null);
    if (entries.some((entry) => entry.id === id)) dropAt(id, to);
  }

  function choices(entryId: string): MoveChoice[] {
    const current = tierOf(entryId);
    const list: MoveChoice[] = rows
      .filter((row) => row.tier.id !== current)
      .map((row) => ({
        key: `tier-${row.tier.id}`,
        label: viewsText.placeIn(row.tier.label),
        onSelect: () => place(entryId, row.tier.id, row.entries.length),
      }));
    if (current === null) return list;
    const ids = idsOf(current);
    const index = ids.indexOf(entryId);
    if (index > 0) {
      list.push({
        key: 'earlier',
        label: viewsText.moveEarlier,
        onSelect: () => place(entryId, current, index - 1),
        separated: list.length > 0,
      });
    }
    if (index < ids.length - 1) {
      list.push({
        key: 'later',
        label: viewsText.moveLater,
        onSelect: () => place(entryId, current, index + 1),
        separated: list.length > 0 && index === 0,
      });
    }
    list.push({
      key: 'unplace',
      label: viewsText.unplace,
      onSelect: () => unplace(entryId),
      separated: true,
    });
    return list;
  }

  function cards(list: SpaceEntry[], tier: string | null) {
    const marker = target?.tier === tier ? target.index : -1;
    return (
      <>
        {list.map((entry, index) => (
          <li
            key={entry.id}
            className="flex items-stretch gap-1"
            onDragOver={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              const after = event.clientX > box.left + box.width / 2;
              over(event, { tier, index: tier === null ? list.length : index + (after ? 1 : 0) });
            }}
          >
            {marker === index && tier !== null && <DropMarker />}
            <TierCard
              entry={entry}
              cover={cover}
              picture={pictures[entry.id] ?? null}
              context={context}
              dragging={dragged === entry.id}
              choices={choices(entry.id)}
              onDragStart={() => setDragged(entry.id)}
              onDragEnd={() => {
                setDragged(null);
                setTarget(null);
              }}
            />
          </li>
        ))}
        {marker === list.length && tier !== null && list.length > 0 && <DropMarker />}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <KeptHere change={(one) => one.kind === 'place' && one.viewId === view.id} />
      <div
        role="group"
        aria-label={viewsText.tierList(view.name)}
        className="flex flex-col gap-1.5 overflow-hidden rounded-2xl border-2 border-border"
      >
        {rows.map((row) => (
          <section
            key={row.tier.id}
            aria-label={viewsText.column(row.tier.label, row.entries.length)}
            onDragOver={(event) => over(event, { tier: row.tier.id, index: row.entries.length })}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setTarget(null);
              }
            }}
            onDrop={(event) => drop(event, { tier: row.tier.id, index: row.entries.length })}
            className="flex min-h-24 bg-sidebar"
          >
            <h3
              className="flex w-20 shrink-0 items-center justify-center p-2 text-center text-xl font-extrabold break-words text-[#0b1a10] sm:w-24"
              style={{ backgroundColor: TIER_COLOR_VALUES[row.tier.color] }}
            >
              {row.tier.label}
            </h3>
            <ul
              className={cn(
                'flex min-w-0 flex-1 flex-wrap content-start gap-2 p-2',
                target?.tier === row.tier.id && 'bg-secondary',
              )}
            >
              {row.entries.length === 0 && (
                <li className="flex items-center px-2 text-sm text-muted-foreground">
                  {target?.tier === row.tier.id ? viewsText.dropHere : ''}
                </li>
              )}
              {cards(row.entries, row.tier.id)}
            </ul>
          </section>
        ))}
      </div>

      <section
        aria-label={viewsText.unplaced}
        onDragOver={(event) => over(event, { tier: null, index: unplaced.length })}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget(null);
        }}
        onDrop={(event) => drop(event, { tier: null, index: unplaced.length })}
        className="flex flex-col gap-2"
      >
        <h3 className="text-[15px] font-extrabold">
          {viewsText.unplaced}{' '}
          <span className="font-bold text-muted-foreground">· {unplaced.length}</span>
        </h3>
        <p className="text-sm text-muted-foreground">
          {unplaced.length === 0 ? viewsText.allPlaced : viewsText.unplacedHint}
        </p>
        <ul
          className={cn(
            'flex min-h-24 flex-wrap content-start gap-2 rounded-2xl border-2 border-dashed p-2',
            target?.tier === null ? 'border-primary bg-secondary' : 'border-border-strong',
          )}
        >
          {cards(unplaced, null)}
        </ul>
      </section>
    </div>
  );
}

function DropMarker() {
  return <span aria-hidden="true" className="w-1 shrink-0 rounded-full bg-primary" />;
}

function TierCard({
  entry,
  cover,
  picture: added,
  context,
  dragging,
  choices,
  onDragStart,
  onDragEnd,
}: {
  entry: SpaceEntry;
  cover: ViewColumn | null;
  picture: string | null;
  context: ViewContext;
  dragging: boolean;
  choices: MoveChoice[];
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  const title = cellText(entry, { key: '$title', label: '', def: null }, context) ?? '';
  const fromField = cover?.def ? coverUrl(cover.def, entry.fields[cover.def.key]) : null;
  const picture = cover?.key === PICTURE_COVER || cover?.def ? (fromField ?? added) : null;
  const pictured = cover !== null;

  return (
    <div
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(ENTRY_DRAG_TYPE, entry.id);
        event.dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={cn(
        'group relative flex cursor-grab flex-col overflow-hidden rounded-xl border-2 border-border bg-card select-none hover:border-primary active:cursor-grabbing',
        pictured ? 'w-24' : 'min-h-20 w-32',
        dragging && 'opacity-50',
      )}
    >
      {pictured && (
        <div className="flex size-[5.75rem] items-center justify-center bg-secondary">
          {picture && broken !== picture ? (
            <img
              src={picture}
              alt=""
              loading="lazy"
              draggable={false}
              referrerPolicy="no-referrer"
              onError={() => setBroken(picture)}
              className="size-full object-cover"
            />
          ) : (
            <TypeIcon
              icon={context.types.get(entry.type_id)?.icon ?? null}
              className="size-8 text-muted-foreground"
            />
          )}
        </div>
      )}
      <Link
        to={`/fiches/${entry.id}`}
        draggable={false}
        className={cn(
          'line-clamp-2 px-2 font-extrabold break-words underline-offset-4 hover:underline',
          pictured ? 'py-1 text-xs' : 'my-auto py-2 text-sm',
        )}
      >
        {title}
      </Link>
      <MoveMenu
        title={title}
        choices={choices}
        className="absolute top-1 right-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
      />
    </div>
  );
}
