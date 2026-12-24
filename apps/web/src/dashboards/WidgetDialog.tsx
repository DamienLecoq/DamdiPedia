import {
  COUNT_MEASURE,
  DURATION_MEASURE,
  newWidget,
  SESSIONS_SOURCE,
  VIEW_SOURCE_PREFIX,
  WIDGET_COUNTS,
  WIDGET_KINDS,
  WIDGET_MONTHS,
  WIDGET_PERIODS,
  widgetSchema,
  type EntryType,
  type Space,
  type Widget,
  type WidgetKind,
  type WidgetPeriod,
} from '@damdipedia/shared';
import { CalendarRange, ChartColumn, Hash, ListOrdered, Target } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { FormField } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useTypeSpaces, useViews } from '@/data/queries';
import { cn } from '@/lib/utils';
import { dashboardsText } from '@/texts/dashboards';
import { dateColumns, viewColumns } from '@/views/engine';
import { isSummable, widgetSpace } from './widgets';

const KIND_ICONS = {
  number: Hash,
  monthly: ChartColumn,
  skills: Target,
  latest: ListOrdered,
  goals: CalendarRange,
} satisfies Record<WidgetKind, unknown>;

/**
 * Adds a widget ('new') or sets one: what it shows, then where it looks and what it counts. Only
 * the settings of the kind chosen show.
 */
export function WidgetDialog({
  widget,
  dashboardSpace,
  spaces,
  types,
  onOpenChange,
  onSave,
}: {
  widget: Widget | 'new' | null;
  dashboardSpace: string | null;
  /** The spaces a widget of the account's dashboard may look at. */
  spaces: Space[];
  types: EntryType[];
  onOpenChange: (open: boolean) => void;
  onSave: (widget: Widget) => void;
}) {
  return (
    <Dialog open={widget !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* Mounted while open: each opening starts from the widget as it is. */}
        {widget !== null && (
          <WidgetForm
            initial={widget === 'new' ? null : widget}
            dashboardSpace={dashboardSpace}
            spaces={spaces}
            types={types}
            onSave={onSave}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function WidgetForm({
  initial,
  dashboardSpace,
  spaces,
  types,
  onSave,
}: {
  initial: Widget | null;
  dashboardSpace: string | null;
  spaces: Space[];
  types: EntryType[];
  onSave: (widget: Widget) => void;
}) {
  const [draft, setDraft] = useState<Widget>(
    () => initial ?? newWidget('number', crypto.randomUUID()),
  );
  const set = (patch: Partial<Widget>) => setDraft((old) => ({ ...old, ...patch }));
  const spaceId = widgetSpace(draft, dashboardSpace);
  const typeSpaces = useTypeSpaces();
  const views = useViews(spaceId ?? '', spaceId !== null && draft.kind === 'latest');

  // The types of the space looked at, outside the system types (sessions have their own source).
  const spaceTypes =
    spaceId === null
      ? []
      : types.filter(
          (type) =>
            type.system_kind === null &&
            (typeSpaces.data ?? []).some(
              (link) => link.space_id === spaceId && link.type_id === type.id,
            ),
        );
  const spaceViews = draft.kind === 'latest' ? (views.data ?? []) : [];
  const sources = new Set([
    SESSIONS_SOURCE,
    ...spaceTypes.map((type) => type.id),
    ...spaceViews.map((view) => `${VIEW_SOURCE_PREFIX}${view.id}`),
  ]);
  // A source no longer offered (another space, another kind) falls back to the sessions.
  const source = sources.has(draft.source) ? draft.source : SESSIONS_SOURCE;
  const type = types.find((candidate) => candidate.id === source);
  const summed = (type?.fields ?? []).filter(isSummable);
  const measures =
    source === SESSIONS_SOURCE
      ? [COUNT_MEASURE, DURATION_MEASURE]
      : [COUNT_MEASURE, ...summed.map((def) => def.key)];
  const measure = measures.includes(draft.measure) ? draft.measure : COUNT_MEASURE;
  const dates = type
    ? dateColumns(viewColumns(type)).filter((column) => column.key !== '$updated')
    : [];
  const dateBy = dates.some((column) => column.key === draft.date_by)
    ? draft.date_by
    : (dates[0]?.key ?? '$created');
  const counted = draft.kind === 'number' || draft.kind === 'monthly';
  const sourced = counted || draft.kind === 'latest';

  function submit(event: FormEvent) {
    event.preventDefault();
    const widget = widgetSchema.parse({
      ...draft,
      title: draft.title.trim(),
      space_id: dashboardSpace === null ? draft.space_id : null,
      source,
      measure,
      date_by: dateBy,
    });
    onSave(widget);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{initial ? dashboardsText.editTitle : dashboardsText.newTitle}</DialogTitle>
      </DialogHeader>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-[15px] font-extrabold text-sidebar-foreground">
          {dashboardsText.kind}
        </legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {WIDGET_KINDS.map((option) => {
            const Icon = KIND_ICONS[option];
            const chosen = draft.kind === option;
            return (
              <label
                key={option}
                className={cn(
                  'flex cursor-pointer flex-col gap-1 rounded-xl border-2 p-3 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring',
                  chosen ? 'border-primary bg-accent' : 'border-border-strong hover:bg-secondary',
                )}
              >
                <input
                  type="radio"
                  name="widget-kind"
                  value={option}
                  checked={chosen}
                  onChange={() => set({ kind: option })}
                  className="sr-only"
                />
                <span className="flex items-center gap-2 font-extrabold">
                  <Icon aria-hidden="true" className="size-5" />
                  {dashboardsText.kinds[option]}
                </span>
                <span className="text-sm text-muted-foreground">
                  {dashboardsText.kindHints[option]}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {dashboardSpace === null && (
        <FormField label={dashboardsText.space} htmlFor="widget-space">
          <NativeSelect
            id="widget-space"
            value={draft.space_id ?? ''}
            onChange={(event) => set({ space_id: event.target.value || null })}
          >
            <option value="">{dashboardsText.allSpaces}</option>
            {spaces.map((space) => (
              <option key={space.id} value={space.id}>
                {space.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}

      {sourced && (
        <FormField
          label={dashboardsText.source}
          htmlFor="widget-source"
          hint={spaceId === null ? dashboardsText.sourceHint : undefined}
        >
          <NativeSelect
            id="widget-source"
            value={source}
            onChange={(event) => set({ source: event.target.value, measure: COUNT_MEASURE })}
          >
            <option value={SESSIONS_SOURCE}>{dashboardsText.sessions}</option>
            {spaceTypes.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.name}
              </option>
            ))}
            {spaceViews.map((view) => (
              <option key={view.id} value={`${VIEW_SOURCE_PREFIX}${view.id}`}>
                {dashboardsText.view(view.name)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}

      {counted && (
        <FormField label={dashboardsText.measure} htmlFor="widget-measure">
          <NativeSelect
            id="widget-measure"
            value={measure}
            onChange={(event) => set({ measure: event.target.value })}
          >
            {measures.map((key) => {
              const def = summed.find((candidate) => candidate.key === key);
              return (
                <option key={key} value={key}>
                  {key === DURATION_MEASURE
                    ? dashboardsText.duration
                    : def
                      ? dashboardsText.sumOf(def.label)
                      : source === SESSIONS_SOURCE
                        ? dashboardsText.countSessions
                        : dashboardsText.count}
                </option>
              );
            })}
          </NativeSelect>
        </FormField>
      )}

      {counted && type && (
        <FormField label={dashboardsText.dateBy} htmlFor="widget-date">
          <NativeSelect
            id="widget-date"
            value={dateBy}
            onChange={(event) => set({ date_by: event.target.value })}
          >
            {dates.map((column) => (
              <option key={column.key} value={column.key}>
                {column.key === '$created' ? dashboardsText.createdOn : column.label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}

      {draft.kind === 'number' && (
        <FormField label={dashboardsText.period} htmlFor="widget-period">
          <NativeSelect
            id="widget-period"
            value={draft.period}
            onChange={(event) => set({ period: event.target.value as WidgetPeriod })}
          >
            {WIDGET_PERIODS.map((period) => (
              <option key={period} value={period}>
                {dashboardsText.periodOptions[period]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}

      {draft.kind === 'monthly' && (
        <FormField label={dashboardsText.months} htmlFor="widget-months">
          <NativeSelect
            id="widget-months"
            value={draft.months}
            onChange={(event) => set({ months: Number(event.target.value) === 12 ? 12 : 6 })}
          >
            {WIDGET_MONTHS.map((count) => (
              <option key={count} value={count}>
                {dashboardsText.monthCount(count)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}

      {draft.kind === 'latest' && (
        <FormField label={dashboardsText.latestCount} htmlFor="widget-count">
          <NativeSelect
            id="widget-count"
            value={draft.count}
            onChange={(event) => {
              const count = WIDGET_COUNTS.find((one) => one === Number(event.target.value));
              if (count) set({ count });
            }}
          >
            {WIDGET_COUNTS.map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}

      <FormField
        label={dashboardsText.titleLabel}
        htmlFor="widget-title"
        hint={dashboardsText.titleHint}
      >
        <Input
          id="widget-title"
          maxLength={80}
          value={draft.title}
          onChange={(event) => set({ title: event.target.value })}
        />
      </FormField>

      <DialogFooter>
        <Button type="submit">{initial ? dashboardsText.save : dashboardsText.add}</Button>
      </DialogFooter>
    </form>
  );
}
