import {
  COUNT_MEASURE,
  DURATION_MEASURE,
  formatDuration,
  readFieldValue,
  SESSIONS_SOURCE,
  VIEW_SOURCE_PREFIX,
  type EntryType,
  type FieldDef,
  type View,
  type Widget,
  type WidgetPeriod,
} from '@damdipedia/shared';
import type { SessionSummary, SpaceEntry } from '@/data/repo';
import { addMonths, localDay } from '@/lib/dates';
import { dashboardsText } from '@/texts/dashboards';
import { dateColumnOf, entryDay, viewColumns } from '@/views/engine';

/**
 * What a widget shows, computed from what the app already loads: the sessions, the entries of a
 * space, the skills, the goals. Nothing is stored but the widgets' settings.
 */

/** The space a widget looks at: its dashboard's, or, on the account's, the one it names. */
export function widgetSpace(widget: Widget, dashboardSpace: string | null): string | null {
  return dashboardSpace ?? widget.space_id;
}

/** The view a widget shows the latest entries of, by its id; undefined for any other source. */
export function viewIdOf(source: string): string | undefined {
  return source.startsWith(VIEW_SOURCE_PREFIX)
    ? source.slice(VIEW_SOURCE_PREFIX.length)
    : undefined;
}

/** A field that can be summed: a number or a duration. */
export function isSummable(def: FieldDef): boolean {
  return def.kind === 'number' || def.kind === 'duration';
}

/** The field a widget sums, when it sums one of its type. */
export function measuredField(
  widget: Widget,
  type: Pick<EntryType, 'fields'> | undefined,
): FieldDef | undefined {
  if (widget.measure === COUNT_MEASURE || widget.measure === DURATION_MEASURE) return undefined;
  return type?.fields.find((def) => def.key === widget.measure && isSummable(def));
}

export interface WidgetNames {
  type: (id: string) => Pick<EntryType, 'name' | 'fields'> | undefined;
  view: (id: string) => Pick<View, 'name'> | undefined;
}

/** What the figure counts: « Temps de séance », « Fiches « Jeu » », « Total : Distance ». */
function measureLabel(widget: Widget, names: WidgetNames): string {
  if (widget.source === SESSIONS_SOURCE) {
    return widget.measure === DURATION_MEASURE
      ? dashboardsText.sessionTime
      : dashboardsText.sessions;
  }
  const type = names.type(widget.source);
  const field = measuredField(widget, type);
  if (field) return dashboardsText.totalOf(field.label);
  return dashboardsText.entriesOf(type?.name ?? '…');
}

/** The widget's title: the one given, or one that says what it shows. */
export function widgetTitle(widget: Widget, names: WidgetNames): string {
  const given = widget.title.trim();
  if (given !== '') return given;
  switch (widget.kind) {
    case 'number':
      return measureLabel(widget, names);
    case 'monthly':
      return dashboardsText.perMonth(measureLabel(widget, names));
    case 'skills':
      return dashboardsText.skillsInProgress;
    case 'goals':
      return dashboardsText.goals;
    case 'latest': {
      if (widget.source === SESSIONS_SOURCE) return dashboardsText.latestSessions;
      const viewId = viewIdOf(widget.source);
      if (viewId) return dashboardsText.viewNamed(names.view(viewId)?.name ?? '…');
      return dashboardsText.latestOf(names.type(widget.source)?.name ?? '…');
    }
  }
}

/** One thing measured: its day (YYYY-MM-DD) if it has one, and what it adds. */
export interface Measured {
  day: string | undefined;
  value: number;
}

/** The sessions of the space looked at (all when null), each counted or by its duration. */
export function sessionValues(
  sessions: readonly SessionSummary[],
  widget: Widget,
  spaceId: string | null,
): Measured[] {
  return sessions
    .filter((session) => spaceId === null || session.space_ids.includes(spaceId))
    .map((session) => ({
      day: session.date ?? localDay(new Date(session.created_at)),
      value: widget.measure === DURATION_MEASURE ? (session.duration_min ?? 0) : 1,
    }));
}

/** The entries of a type, each counted or by the field summed, on the date chosen. */
export function entryValues(
  entries: readonly SpaceEntry[],
  type: EntryType,
  widget: Widget,
): Measured[] {
  const field = measuredField(widget, type);
  const date = dateColumnOf(viewColumns(type), widget.date_by);
  return entries
    .filter((entry) => entry.type_id === type.id)
    .map((entry) => {
      const raw = field ? readFieldValue(field, entry.fields[field.key]) : 1;
      return { day: entryDay(entry, date), value: typeof raw === 'number' ? raw : 0 };
    });
}

/** Whether a day falls in the period, counted from today. An undated thing counts only in all. */
export function inPeriod(day: string | undefined, period: WidgetPeriod, today: string): boolean {
  if (period === 'all') return true;
  if (day === undefined) return false;
  return day.startsWith(period === 'month' ? today.slice(0, 7) : today.slice(0, 4));
}

export function totalOf(values: readonly Measured[], period: WidgetPeriod, today: string): number {
  return values.reduce(
    (sum, item) => (inPeriod(item.day, period, today) ? sum + item.value : sum),
    0,
  );
}

/** The last months, the current one last, with what each adds up to. */
export function byMonth(
  values: readonly Measured[],
  months: number,
  today: string,
): Array<{ month: string; value: number }> {
  const current = today.slice(0, 7);
  const list = Array.from({ length: months }, (_, index) => ({
    month: addMonths(current, index - months + 1),
    value: 0,
  }));
  const byKey = new Map(list.map((item) => [item.month, item]));
  for (const item of values) {
    const month = item.day ? byKey.get(item.day.slice(0, 7)) : undefined;
    if (month) month.value += item.value;
  }
  return list;
}

const numbers = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

/** « 14 h 30 », « 23 », « 42,5 km ». */
export function formatMeasure(value: number, widget: Widget, type: EntryType | undefined): string {
  if (widget.source === SESSIONS_SOURCE) {
    return widget.measure === DURATION_MEASURE ? formatDuration(value) : numbers.format(value);
  }
  const field = measuredField(widget, type);
  if (field?.kind === 'duration') return formatDuration(value);
  const unit = field?.unit?.trim();
  return unit ? `${numbers.format(value)} ${unit}` : numbers.format(value);
}
