import {
  EMPTY_VIEW_CONFIG,
  isBoardKind,
  type EntryType,
  type View,
  type ViewConfig,
  type ViewSort,
} from '@damdipedia/shared';
import { List, Plus, SlidersHorizontal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { LoadError, Loading } from '@/components/common';
import { EmptyCard } from '@/components/EmptyCard';
import { Button } from '@/components/ui/button';
import {
  useEntryPictures,
  useEntryTitles,
  useSpaceEntries,
  useTypeSpaces,
  useTypes,
  useUpdateView,
  useViews,
} from '@/data/queries';
import type { SpaceEntry } from '@/data/repo';
import { cn } from '@/lib/utils';
import { spacesText } from '@/texts/spaces';
import { viewsText } from '@/texts/views';
import {
  applyView,
  coverColumns,
  dateColumnOf,
  DEFAULT_HIDDEN,
  firstEntries,
  groupableColumns,
  isActiveFilter,
  nextSort,
  referencedEntryIds,
  viewColumns,
  visibleColumns,
  type ViewContext,
} from './engine';
import { BoardView } from './BoardView';
import { CalendarView } from './CalendarView';
import { GalleryView } from './GalleryView';
import { LAYOUT_ICONS, layoutOf } from './layouts';
import { NewViewDialog } from './NewViewDialog';
import { TableView } from './TableView';
import { TierListView } from './TierListView';
import { TimelineView } from './TimelineView';
import { ViewSettingsDialog } from './ViewSettingsDialog';

/** The view chosen, in the address: a link or a reload opens the same one. */
const VIEW_PARAM = 'vue';
/** « Toutes les fiches » in the address, when the space opens on another view (plan, line 56). */
const ALL_VIEWS = 'toutes';
/** A table or a gallery shows this many entries, then « Afficher plus » (plan, line 56). */
const PAGE_SIZE = 24;

/**
 * The entries of a space through its views (spec 3): "Toutes les fiches", always there, and the
 * views made for this space, as tabs. The space opens on its first tab: the view chosen to open
 * first, if any, then "Toutes les fiches" (plan, line 56). A view shows its entries as a table, a
 * gallery, columns or a tier list, sorted, filtered and grouped as its settings say.
 */
export function SpaceViews({
  spaceId,
  defaultViewId,
}: {
  spaceId: string;
  /** The view the space opens on, null for "Toutes les fiches". */
  defaultViewId: string | null;
}) {
  const entries = useSpaceEntries(spaceId);
  const views = useViews(spaceId);
  const types = useTypes();
  const typeSpaces = useTypeSpaces();

  const failed = [entries, views, types].find((query) => query.isError);
  if (failed) return <LoadError error={failed.error} onRetry={() => void failed.refetch()} />;
  if (!entries.data || !views.data || !types.data) return <Loading />;

  // The types offered for a new view: those proposed here, and those of its entries.
  const here = new Set([
    ...(typeSpaces.data ?? [])
      .filter((link) => link.space_id === spaceId)
      .map((link) => link.type_id),
    ...entries.data.map((entry) => entry.type_id),
  ]);
  const spaceTypes = types.data.filter((type) => type.system_kind === null && here.has(type.id));

  return (
    <LoadedViews
      spaceId={spaceId}
      defaultViewId={defaultViewId}
      entries={entries.data}
      views={views.data}
      types={types.data}
      spaceTypes={spaceTypes}
    />
  );
}

function LoadedViews({
  spaceId,
  defaultViewId,
  entries,
  views,
  types,
  spaceTypes,
}: {
  spaceId: string;
  defaultViewId: string | null;
  entries: SpaceEntry[];
  views: View[];
  types: EntryType[];
  spaceTypes: EntryType[];
}) {
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  // "Toutes les fiches" is not saved: a click on a header sorts it until the page is left.
  const [defaultSort, setDefaultSort] = useState<ViewSort | null>(null);
  const updateView = useUpdateView(spaceId);
  // How many entries a table or a gallery shows: a page, then more on demand.
  const [limit, setLimit] = useState(PAGE_SIZE);

  const defaultView = views.find((candidate) => candidate.id === defaultViewId) ?? null;
  const chosen = params.get(VIEW_PARAM);
  const view =
    chosen === ALL_VIEWS
      ? null
      : (views.find((candidate) => candidate.id === chosen) ?? defaultView);
  const config: ViewConfig = view?.config ?? {
    ...EMPTY_VIEW_CONFIG,
    sort: defaultSort,
    hidden: DEFAULT_HIDDEN,
  };
  const typeMap = useMemo(() => new Map(types.map((type) => [type.id, type])), [types]);
  const type = view?.type_id ? (typeMap.get(view.type_id) ?? null) : null;
  const columns = viewColumns(type);
  const shown = visibleColumns(columns, config.hidden);
  const titles = useEntryTitles(referencedEntryIds(entries, shown));
  const layout = layoutOf(view);
  // The pictures added to the entries, for the covers of a gallery or a tier list.
  const covered = (layout === 'gallery' || layout === 'tierlist') && config.cover !== null;
  const pictures = useEntryPictures(
    covered
      ? entries
          .filter((entry) => !view?.type_id || entry.type_id === view.type_id)
          .map((entry) => entry.id)
      : [],
    covered,
  );
  const context: ViewContext = {
    types: typeMap,
    titleOf: (id) => {
      const found = titles.data?.find((candidate) => candidate.id === id);
      return found ? found.title.trim() || '…' : undefined;
    },
  };

  if (entries.length === 0 && views.length === 0) {
    return <EmptyCard>{spacesText.noEntries}</EmptyCard>;
  }

  /** Shows a view, null for "Toutes les fiches": the one the space opens on needs no address. */
  function select(id: string | null) {
    setLimit(PAGE_SIZE);
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (id === (defaultView?.id ?? null)) next.delete(VIEW_PARAM);
        else next.set(VIEW_PARAM, id ?? ALL_VIEWS);
        return next;
      },
      { replace: true },
    );
  }

  function sortBy(key: string) {
    if (!view) {
      setDefaultSort((current) => nextSort(current, key));
      return;
    }
    updateView.mutate({
      id: view.id,
      patch: { config: { ...config, sort: nextSort(config.sort, key) } },
    });
  }

  // Columns and tier lists place their entries themselves: no groups.
  const grouped = layout === 'table' || layout === 'gallery';
  const result = applyView(
    entries,
    { typeId: view?.type_id ?? null, config: grouped ? config : { ...config, group_by: null } },
    columns,
    context,
  );
  const name = view?.name ?? viewsText.allEntries;
  const dated = layout === 'timeline' || layout === 'calendar';
  const date = dateColumnOf(columns, config.date_by);
  // A timeline and a calendar are in the order of their date: their sort only says which way.
  const newestFirst = config.sort?.key === date.key && config.sort.dir === 'desc';
  const summary = dated
    ? [viewsText.datedBy(date.label)]
    : describeConfig(grouped ? config : { ...config, group_by: null }, columns);
  const shownEntries = result.groups.flatMap((group) => group.entries);
  // A table or a gallery by pages; columns, tier lists and dated views read at once, whole.
  const page = firstEntries(result, limit);
  const paged = !view || layout === 'table' || layout === 'gallery';
  const left = paged ? result.count - limit : 0;
  const boardField =
    columns.find(
      (column) => column.key === config.group_by && column.def && isBoardKind(column.def.kind),
    )?.def ?? null;
  const coverColumn = coverColumns(columns).find((column) => column.key === config.cover) ?? null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 border-b-2 border-border">
        <div
          role="group"
          aria-label={viewsText.tabs}
          className="-mb-0.5 flex min-w-0 flex-1 gap-1 overflow-x-auto"
        >
          {[
            ...(defaultView ? [defaultView] : []),
            null,
            ...views.filter((one) => one !== defaultView),
          ].map((candidate) =>
            candidate ? (
              <ViewTab
                key={candidate.id}
                selected={candidate.id === view?.id}
                icon={LAYOUT_ICONS[layoutOf(candidate)]}
                onClick={() => select(candidate.id)}
              >
                {candidate.name}
              </ViewTab>
            ) : (
              <ViewTab key={ALL_VIEWS} selected={!view} icon={List} onClick={() => select(null)}>
                {viewsText.allEntries}
              </ViewTab>
            ),
          )}
        </div>
        <Button variant="ghost" size="sm" className="mb-1" onClick={() => setCreating(true)}>
          <Plus aria-hidden="true" className="size-4" />
          <span className="sr-only sm:not-sr-only">{viewsText.newView}</span>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          {[viewsText.count(result.count), ...summary].join(' · ')}
        </p>
        {view && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <SlidersHorizontal aria-hidden="true" className="size-4" />
            {viewsText.edit}
          </Button>
        )}
      </div>

      {result.count === 0 ? (
        <EmptyCard>{entries.length === 0 ? spacesText.noEntries : viewsText.noMatch}</EmptyCard>
      ) : view && layout === 'board' ? (
        boardField ? (
          <BoardView
            name={name}
            spaceId={spaceId}
            entries={shownEntries}
            field={boardField}
            columns={shown}
            context={context}
          />
        ) : (
          <EmptyCard>{viewsText.boardNoField}</EmptyCard>
        )
      ) : view && layout === 'tierlist' ? (
        <TierListView
          view={view}
          entries={shownEntries}
          cover={coverColumn}
          pictures={pictures.data ?? {}}
          context={context}
        />
      ) : view && layout === 'timeline' ? (
        <TimelineView
          name={name}
          entries={shownEntries}
          date={date}
          columns={shown}
          newestFirst={newestFirst}
          context={context}
        />
      ) : view && layout === 'calendar' ? (
        <CalendarView name={name} entries={shownEntries} date={date} />
      ) : layout === 'gallery' ? (
        <GalleryView
          result={page}
          columns={shown}
          cover={coverColumn}
          pictures={pictures.data ?? {}}
          context={context}
        />
      ) : (
        <TableView
          name={name}
          result={page}
          columns={shown}
          sort={config.sort}
          context={context}
          onSort={sortBy}
        />
      )}

      {left > 0 && (
        <Button
          variant="outline"
          className="self-center"
          onClick={() => setLimit(limit + PAGE_SIZE)}
        >
          {viewsText.showMore(left)}
        </Button>
      )}

      <NewViewDialog
        spaceId={spaceId}
        types={spaceTypes}
        open={creating}
        onOpenChange={setCreating}
        onCreated={(id) => {
          setCreating(false);
          select(id);
        }}
      />
      {view && (
        <ViewSettingsDialog
          view={view}
          openedFirst={view.id === defaultView?.id}
          type={type}
          types={spaceTypes}
          open={editing}
          onOpenChange={setEditing}
          onDeleted={() => {
            setEditing(false);
            select(null);
          }}
        />
      )}
    </div>
  );
}

/** "Triée par note, décroissant", "2 filtres", "regroupée par statut": what the view does. */
function describeConfig(config: ViewConfig, columns: ReturnType<typeof viewColumns>): string[] {
  const label = (key: string | null | undefined) =>
    columns.find((column) => column.key === key)?.label;
  const parts: string[] = [];
  const sorted = label(config.sort?.key);
  if (sorted) parts.push(viewsText.sortedBy(sorted, config.sort?.dir === 'desc'));
  const filters = config.filters.filter((filter) => isActiveFilter(filter, columns)).length;
  if (filters > 0) parts.push(viewsText.filterCount(filters));
  const grouped = groupableColumns(columns).find((column) => column.key === config.group_by);
  if (grouped) parts.push(viewsText.groupedBy(grouped.label));
  return parts;
}

function ViewTab({
  selected,
  icon: Icon,
  onClick,
  children,
}: {
  selected: boolean;
  icon: typeof List;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        'flex min-h-11 shrink-0 items-center gap-2 border-b-[3px] px-3 font-extrabold whitespace-nowrap',
        selected
          ? 'border-primary text-foreground'
          : 'border-transparent text-muted-foreground hover:text-foreground',
      )}
    >
      <Icon aria-hidden="true" className="size-4" />
      <span className="max-w-48 truncate">{children}</span>
    </button>
  );
}
