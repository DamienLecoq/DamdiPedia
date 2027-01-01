import {
  defaultGlobalWidgets,
  defaultSpaceWidgets,
  LEVEL_NAMES,
  SESSIONS_SOURCE,
  type EntryType,
  type Space,
  type View,
  type Widget,
} from '@damdipedia/shared';
import { ArrowLeft, ArrowRight, Ellipsis, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { GOALS_HASH } from '@/calendar/year-goals';
import { LoadError, Loading, Problem, SpaceDot } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  useDashboard,
  useGoals,
  useSaveDashboard,
  useSessions,
  useSkills,
  useSpaceEntries,
  useSpaceDashboards,
  useSpaces,
  useTypes,
  useViews,
} from '@/data/queries';
import { bySessionDate } from '@/data/repo';
import { dayDate, formatDay, localDay } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { dashboardsText } from '@/texts/dashboards';
import { describeError } from '@/texts/errors';
import { applyView, viewColumns } from '@/views/engine';
import { MonthlyChart } from './MonthlyChart';
import { WidgetDialog } from './WidgetDialog';
import {
  byMonth,
  entryValues,
  formatMeasure,
  sessionValues,
  totalOf,
  viewIdOf,
  widgetSpace,
  widgetTitle,
  type Measured,
  type WidgetNames,
} from './widgets';

/** How many skills or goals a widget lists. */
const LISTED = 6;

/**
 * A dashboard (spec 7): the account's (spaceId null) or a space's. Until it is changed, the app's
 * usual widgets show; adding, setting, moving or removing one saves the whole list.
 */
export function Dashboard({ spaceId }: { spaceId: string | null }) {
  const saved = useDashboard(spaceId);
  const spaces = useSpaces();
  const types = useTypes();
  const save = useSaveDashboard(spaceId);
  const [editing, setEditing] = useState<Widget | 'new' | null>(null);
  const openSpaces = (spaces.data ?? []).filter((space) => space.archived_at === null);
  // The account's dashboard, while never changed, stands each space by its own dashboard's lead.
  const usual = spaceId === null && saved.isSuccess && saved.data === null;
  const leads = useSpaceDashboards(usual ? openSpaces.map((space) => space.id) : []);

  const failed = saved.isError ? saved : spaces.isError ? spaces : types.isError ? types : null;
  if (failed) return <LoadError error={failed.error} onRetry={() => void failed.refetch()} />;
  if (!saved.isSuccess || !spaces.isSuccess || !types.isSuccess || leads.isPending)
    return <Loading />;

  const widgets =
    saved.data ??
    (spaceId === null
      ? defaultGlobalWidgets(
          openSpaces.map((space, index) => ({
            id: space.id,
            widgets: leads.widgets[index] ?? null,
          })),
        )
      : defaultSpaceWidgets());
  const typeById = new Map(types.data.map((type) => [type.id, type]));
  const change = (next: Widget[]) => save.mutate(next);
  const move = (index: number, by: -1 | 1) => {
    const next = [...widgets];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(index + by, 0, moved);
    change(next);
  };

  return (
    <div className="@container flex flex-col gap-4">
      {widgets.length === 0 ? (
        <p className="text-muted-foreground">{dashboardsText.empty}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
          {widgets.map((widget, index) => (
            <li
              key={widget.id}
              className={cn('flex', widget.kind === 'number' ? 'col-span-1' : 'col-span-2')}
            >
              <WidgetCard
                widget={widget}
                dashboardSpace={spaceId}
                spaces={spaces.data}
                types={typeById}
                onSettings={() => setEditing(widget)}
                onMove={
                  [
                    index > 0 ? () => move(index, -1) : undefined,
                    index < widgets.length - 1 ? () => move(index, 1) : undefined,
                  ] as const
                }
                onRemove={() => change(widgets.filter((other) => other.id !== widget.id))}
              />
            </li>
          ))}
        </ul>
      )}
      {save.isError && <Problem>{describeError(save.error)}</Problem>}
      <Button variant="outline" size="sm" className="self-start" onClick={() => setEditing('new')}>
        <Plus aria-hidden="true" className="size-5" />
        {dashboardsText.addWidget}
      </Button>
      <WidgetDialog
        widget={editing}
        dashboardSpace={spaceId}
        spaces={openSpaces}
        types={types.data}
        onOpenChange={(open) => !open && setEditing(null)}
        onSave={(widget) => {
          setEditing(null);
          change(
            widgets.some((other) => other.id === widget.id)
              ? widgets.map((other) => (other.id === widget.id ? widget : other))
              : [...widgets, widget],
          );
        }}
      />
    </div>
  );
}

interface CardProps {
  widget: Widget;
  dashboardSpace: string | null;
  spaces: Space[];
  types: ReadonlyMap<string, EntryType>;
}

function WidgetCard({
  widget,
  dashboardSpace,
  spaces,
  types,
  onSettings,
  onMove: [onBefore, onAfter],
  onRemove,
}: CardProps & {
  onSettings: () => void;
  onMove: readonly [(() => void) | undefined, (() => void) | undefined];
  onRemove: () => void;
}) {
  const spaceId = widgetSpace(widget, dashboardSpace);
  const views = useViews(spaceId ?? '', spaceId !== null && widget.kind === 'latest');
  const names: WidgetNames = {
    type: (id) => types.get(id),
    view: (id) => views.data?.find((view) => view.id === id),
  };
  const title = widgetTitle(widget, names);
  // On the account's dashboard, the space a widget looks at is named above it.
  const space =
    dashboardSpace === null && spaceId !== null
      ? spaces.find((candidate) => candidate.id === spaceId)
      : undefined;
  const headingId = `widget-${widget.id}`;
  const props = { widget, spaceId, types, views: views.data ?? [] };

  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 flex-1 flex-col gap-3 rounded-2xl border-2 border-border bg-card p-4"
    >
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {space && (
            <span className="flex items-center gap-1.5 truncate text-[13px] font-extrabold text-muted-foreground">
              <SpaceDot color={space.color} size={8} />
              {space.name}
            </span>
          )}
          <h3 id={headingId} className="text-[15px] leading-snug font-extrabold">
            {title}
          </h3>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="-mt-1 -mr-1 size-8 shrink-0 px-0"
              aria-label={dashboardsText.widgetMenu(title)}
            >
              <Ellipsis aria-hidden="true" className="size-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onSettings}>
              <SlidersHorizontal aria-hidden="true" />
              {dashboardsText.settings}
            </DropdownMenuItem>
            {onBefore && (
              <DropdownMenuItem onSelect={onBefore}>
                <ArrowLeft aria-hidden="true" />
                {dashboardsText.moveBefore}
              </DropdownMenuItem>
            )}
            {onAfter && (
              <DropdownMenuItem onSelect={onAfter}>
                <ArrowRight aria-hidden="true" />
                {dashboardsText.moveAfter}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={onRemove}>
              <Trash2 aria-hidden="true" />
              {dashboardsText.remove}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {widget.kind === 'number' && <NumberBody {...props} />}
      {widget.kind === 'monthly' && <MonthlyBody {...props} title={title} />}
      {widget.kind === 'skills' && <SkillsBody spaceId={spaceId} />}
      {widget.kind === 'goals' && <GoalsBody spaceId={spaceId} />}
      {widget.kind === 'latest' && <LatestBody {...props} />}
    </section>
  );
}

interface BodyProps {
  widget: Widget;
  spaceId: string | null;
  types: ReadonlyMap<string, EntryType>;
  views: View[];
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

type Loaded<T> = { state: 'pending' } | { state: 'gone' } | { state: 'ready'; value: T };

/**
 * What a figure or a chart adds up: the sessions of the space looked at, or the entries of a type
 * in it. A type gone, or a type without a space to look in, leaves the widget with nothing.
 */
function useMeasured({ widget, spaceId, types }: BodyProps): Loaded<Measured[]> & {
  retry?: () => void;
  error?: unknown;
} {
  const sessions = useSessions();
  const fromType = widget.source !== SESSIONS_SOURCE;
  const entries = useSpaceEntries(spaceId ?? '', fromType && spaceId !== null);
  if (!fromType) {
    if (sessions.isPending) return { state: 'pending' };
    if (sessions.isError)
      return { state: 'pending', error: sessions.error, retry: () => void sessions.refetch() };
    return { state: 'ready', value: sessionValues(sessions.data, widget, spaceId) };
  }
  const type = types.get(widget.source);
  if (!type || spaceId === null) return { state: 'gone' };
  if (entries.isPending) return { state: 'pending' };
  if (entries.isError)
    return { state: 'pending', error: entries.error, retry: () => void entries.refetch() };
  return { state: 'ready', value: entryValues(entries.data, type, widget) };
}

function Measuring({
  measured,
  children,
}: {
  measured: ReturnType<typeof useMeasured>;
  children: (values: Measured[]) => ReactNode;
}) {
  if (measured.error !== undefined)
    return <LoadError error={measured.error} onRetry={measured.retry ?? (() => undefined)} />;
  if (measured.state === 'gone') return <Quiet>{dashboardsText.gone}</Quiet>;
  if (measured.state === 'pending') return <Loading />;
  return <>{children(measured.value)}</>;
}

function NumberBody(props: BodyProps) {
  const measured = useMeasured(props);
  const { widget, types } = props;
  return (
    <Measuring measured={measured}>
      {(values) => (
        <div className="mt-auto flex flex-col gap-0.5">
          <p className="text-[28px] leading-tight font-extrabold">
            {formatMeasure(
              totalOf(values, widget.period, localDay()),
              widget,
              types.get(widget.source),
            )}
          </p>
          <p className="text-sm text-muted-foreground">{dashboardsText.periods[widget.period]}</p>
        </div>
      )}
    </Measuring>
  );
}

function MonthlyBody(props: BodyProps & { title: string }) {
  const measured = useMeasured(props);
  const { widget, types, title } = props;
  return (
    <Measuring measured={measured}>
      {(values) => (
        <MonthlyChart
          title={title}
          months={byMonth(values, widget.months, localDay())}
          format={(value) => formatMeasure(value, widget, types.get(widget.source))}
        />
      )}
    </Measuring>
  );
}

/** The skills being worked on: something done, not all of it; the latest worked on first. */
function SkillsBody({ spaceId }: { spaceId: string | null }) {
  const skills = useSkills();
  if (skills.isPending) return <Loading />;
  if (skills.isError)
    return <LoadError error={skills.error} onRetry={() => void skills.refetch()} />;
  const shown = skills.data
    .filter(
      (skill) =>
        (spaceId === null || skill.space_ids.includes(spaceId)) &&
        skill.last_worked_at !== null &&
        (skill.items_total === 0 || skill.items_done < skill.items_total),
    )
    .sort((a, b) => (b.last_worked_at ?? '').localeCompare(a.last_worked_at ?? ''))
    .slice(0, LISTED);
  if (shown.length === 0) return <Quiet>{dashboardsText.noSkill}</Quiet>;
  return (
    <ul className="flex flex-col gap-3">
      {shown.map((skill) => {
        const space = spaceId ?? skill.space_ids[0];
        return (
          <li key={skill.id} className="flex flex-col gap-1.5">
            <div className="flex items-baseline gap-3">
              <Link
                to={space ? `/espaces/${space}?competence=${skill.id}` : `/fiches/${skill.id}`}
                className="min-w-0 flex-1 truncate font-bold hover:underline"
              >
                {skill.title || common.untitled}
              </Link>
              <span className="shrink-0 text-sm text-muted-foreground">
                {skill.items_total > 0
                  ? dashboardsText.itemsDone(skill.items_done, skill.items_total)
                  : LEVEL_NAMES[skill.level]}
              </span>
            </div>
            {skill.items_total > 0 && (
              <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${(skill.items_done / skill.items_total) * 100}%` }}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The open goals, the nearest date first, those without a date after; for the account, the way to
 * those of the year.
 */
function GoalsBody({ spaceId }: { spaceId: string | null }) {
  const goals = useGoals();
  if (goals.isPending) return <Loading />;
  if (goals.isError) return <LoadError error={goals.error} onRetry={() => void goals.refetch()} />;
  const shown = goals.data
    .filter(
      (goal) => goal.status === 'open' && (spaceId === null || goal.space_ids.includes(spaceId)),
    )
    .sort(
      (a, b) =>
        (a.target_date ?? '9999').localeCompare(b.target_date ?? '9999') ||
        a.title.localeCompare(b.title, 'fr'),
    )
    .slice(0, LISTED);
  const year = new Date().getFullYear();
  return (
    <>
      {shown.length === 0 ? (
        <Quiet>{dashboardsText.noGoal}</Quiet>
      ) : (
        <EntryList
          rows={shown.map((goal) => ({
            id: goal.id,
            label: goal.title || common.untitled,
            detail: goal.target_date
              ? formatDay(dayDate(goal.target_date).toISOString())
              : undefined,
          }))}
        />
      )}
      {spaceId === null && (
        <Link
          to={`/calendrier?annee=${year}${GOALS_HASH}`}
          className="self-start text-sm font-bold text-muted-foreground hover:text-foreground hover:underline"
        >
          {dashboardsText.goalsOfYear(year)}
        </Link>
      )}
    </>
  );
}

function EntryList({ rows }: { rows: Array<{ id: string; label: string; detail?: string }> }) {
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((row) => (
        <li key={row.id} className="flex items-baseline gap-3">
          <Link
            to={`/fiches/${row.id}`}
            className="min-w-0 flex-1 truncate font-bold hover:underline"
          >
            {row.label}
          </Link>
          {row.detail && (
            <span className="shrink-0 text-sm text-muted-foreground">{row.detail}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The latest sessions, or entries of a type (the latest created first), or of a view, in its order. */
function LatestBody({ widget, spaceId, types, views }: BodyProps) {
  const sessions = useSessions();
  const fromSessions = widget.source === SESSIONS_SOURCE;
  const entries = useSpaceEntries(spaceId ?? '', !fromSessions && spaceId !== null);

  if (fromSessions) {
    if (sessions.isPending) return <Loading />;
    if (sessions.isError)
      return <LoadError error={sessions.error} onRetry={() => void sessions.refetch()} />;
    const shown = sessions.data
      .filter((session) => spaceId === null || session.space_ids.includes(spaceId))
      .sort(bySessionDate)
      .slice(0, widget.count);
    if (shown.length === 0) return <Quiet>{dashboardsText.nothingYet}</Quiet>;
    return (
      <EntryList
        rows={shown.map((session) => ({
          id: session.id,
          label: session.content_text.split('\n')[0]?.trim() || dashboardsText.sessions,
          detail: session.date
            ? formatDay(dayDate(session.date).toISOString())
            : dashboardsText.undated,
        }))}
      />
    );
  }

  const viewId = viewIdOf(widget.source);
  const view = viewId ? views.find((candidate) => candidate.id === viewId) : undefined;
  const type = viewId ? undefined : types.get(widget.source);
  if (spaceId === null || (viewId ? !view : !type)) return <Quiet>{dashboardsText.gone}</Quiet>;
  if (entries.isPending) return <Loading />;
  if (entries.isError)
    return <LoadError error={entries.error} onRetry={() => void entries.refetch()} />;

  let shown;
  if (view) {
    const viewType = view.type_id ? (types.get(view.type_id) ?? null) : null;
    const result = applyView(
      entries.data,
      { typeId: view.type_id, config: view.config },
      viewColumns(viewType),
      { types, titleOf: () => undefined },
    );
    shown = result.groups.flatMap((group) => group.entries);
  } else {
    shown = entries.data
      .filter((entry) => entry.type_id === type?.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  shown = shown.slice(0, widget.count);
  if (shown.length === 0) return <Quiet>{dashboardsText.nothingYet}</Quiet>;
  return (
    <EntryList
      rows={shown.map((entry) => ({
        id: entry.id,
        label: entry.title || common.untitled,
        detail: formatDay(entry.created_at),
      }))}
    />
  );
}
