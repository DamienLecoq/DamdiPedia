import { z } from 'zod';

/**
 * Dashboards (spec 3, 7): one for the account, folded in the journal, and one per space. A dashboard
 * is a list of widgets, the same five kinds everywhere, each set for what it shows. No widget
 * presses: no streak, no countdown, no "late" (spec P2).
 *
 * - number: one figure, how many entries or the sum of a field, over a period;
 * - monthly: the same figure, month by month, as bars;
 * - skills: the skills being worked on, with their progress;
 * - latest: the latest entries of a type, of a view, or the latest sessions;
 * - goals: the open goals, with their date when they have one.
 */

export const WIDGET_KINDS = ['number', 'monthly', 'skills', 'latest', 'goals'] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];

export const WIDGET_PERIODS = ['month', 'year', 'all'] as const;
export type WidgetPeriod = (typeof WIDGET_PERIODS)[number];

export const WIDGET_MONTHS = [6, 12] as const;
export const WIDGET_COUNTS = [3, 5, 10] as const;

/** What a widget counts or sums: the sessions of the journal, or the entries of a type. */
export const SESSIONS_SOURCE = '$sessions';
/** A view as the source of the latest entries: its id after this prefix. */
export const VIEW_SOURCE_PREFIX = 'view:';
/** How many entries; for sessions, `$duration` sums their duration. Else a number field's key. */
export const COUNT_MEASURE = '$count';
export const DURATION_MEASURE = '$duration';

export const DASHBOARD_LIMITS = { widgets: 16, title: 80 } as const;

/**
 * A widget as stored. Every setting is there, whatever the kind, so that changing the kind keeps
 * the others; a kind reads only its own. `space_id` serves the account's dashboard only: the space
 * a widget looks at, or null for all of them; a space's dashboard looks at its space.
 */
export const widgetSchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(WIDGET_KINDS),
  /** Empty: the app names the widget after what it shows. */
  title: z.string().max(DASHBOARD_LIMITS.title),
  space_id: z.uuid().nullable(),
  source: z.string().min(1).max(80),
  measure: z.string().min(1).max(80),
  period: z.enum(WIDGET_PERIODS),
  months: z.union([z.literal(6), z.literal(12)]),
  /** For the entries of a type: the date field that places them, or `$created`. */
  date_by: z.string().min(1).max(80),
  count: z.union([z.literal(3), z.literal(5), z.literal(10)]),
});
export type Widget = z.infer<typeof widgetSchema>;

export const widgetsSchema = z.array(widgetSchema).max(DASHBOARD_LIMITS.widgets);

const WIDGET_DEFAULTS: Omit<Widget, 'id' | 'kind'> = {
  title: '',
  space_id: null,
  source: SESSIONS_SOURCE,
  measure: COUNT_MEASURE,
  period: 'month',
  months: 6,
  date_by: '$created',
  count: 5,
};

/** A widget of this kind, with this id and the usual settings, changed by `settings`. */
export function newWidget(
  kind: WidgetKind,
  id: string,
  settings: Partial<Omit<Widget, 'kind' | 'id'>> = {},
): Widget {
  return { ...WIDGET_DEFAULTS, ...settings, id, kind };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The widgets of a dashboard, read with indulgence: a setting that does not hold takes its usual
 * value, a widget of an unknown kind is left out, and so is a second one with the same id.
 */
export function readWidgets(raw: unknown): Widget[] {
  if (!Array.isArray(raw)) return [];
  const widgets: Widget[] = [];
  for (const [index, item] of raw.entries()) {
    if (!isObject(item)) continue;
    const kind = WIDGET_KINDS.find((candidate) => candidate === item.kind);
    if (!kind) continue;
    const widget: Record<string, unknown> = { ...WIDGET_DEFAULTS, kind };
    const shape = widgetSchema.shape;
    for (const key of Object.keys(WIDGET_DEFAULTS) as Array<keyof typeof WIDGET_DEFAULTS>) {
      if (shape[key].safeParse(item[key]).success) widget[key] = item[key];
    }
    widget.id = shape.id.safeParse(item.id).success ? item.id : `widget-${index}`;
    const parsed = widgetSchema.safeParse(widget);
    if (!parsed.success || widgets.some((other) => other.id === parsed.data.id)) continue;
    widgets.push(parsed.data);
    if (widgets.length >= DASHBOARD_LIMITS.widgets) break;
  }
  return widgets;
}

/** A space's dashboard until it is changed: time spent this month, its skills, its sessions. */
export function defaultSpaceWidgets(): Widget[] {
  return [
    { ...WIDGET_DEFAULTS, id: 'time', kind: 'number', measure: DURATION_MEASURE },
    { ...WIDGET_DEFAULTS, id: 'skills', kind: 'skills' },
    { ...WIDGET_DEFAULTS, id: 'latest', kind: 'latest' },
  ];
}

/** Kinds the account's dashboard already shows for every space: never a space's lead widget. */
const SHOWN_FOR_ALL: readonly WidgetKind[] = ['skills', 'goals'];

/**
 * The widget that stands for a space on the account's dashboard: the first of its own dashboard
 * (as shown, the usual one while it was never changed) that is not a list of skills or goals; the
 * time spent this month when there is none.
 */
export function leadWidget(spaceId: string, widgets: readonly Widget[] | null): Widget {
  const usual = defaultSpaceWidgets();
  const lead =
    (widgets ?? usual).find((widget) => !SHOWN_FOR_ALL.includes(widget.kind)) ?? usual[0]!;
  return { ...lead, id: `space-${spaceId}`, space_id: spaceId };
}

/**
 * The account's dashboard until it is changed (open question 6 of the spec): each space's lead
 * widget, the time month by month, the skills being worked on, the goals. The latest sessions are
 * not there: the journal shows them right under it.
 */
export function defaultGlobalWidgets(
  spaces: ReadonlyArray<{ id: string; widgets: readonly Widget[] | null }>,
): Widget[] {
  return [
    ...spaces
      .slice(0, DASHBOARD_LIMITS.widgets - 3)
      .map((space) => leadWidget(space.id, space.widgets)),
    { ...WIDGET_DEFAULTS, id: 'months', kind: 'monthly', measure: DURATION_MEASURE },
    { ...WIDGET_DEFAULTS, id: 'skills', kind: 'skills' },
    { ...WIDGET_DEFAULTS, id: 'goals', kind: 'goals' },
  ];
}
