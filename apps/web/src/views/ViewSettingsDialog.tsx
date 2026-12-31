import {
  isBoardKind,
  MAX_VIEW_FILTERS,
  tiersOf,
  type EntryType,
  type FilterOp,
  type View,
  type ViewConfig,
  type ViewFilter,
} from '@damdipedia/shared';
import { Plus, Trash2, X } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useUserId } from '@/auth/auth-context';
import { FormField, Problem } from '@/components/common';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { NumberInput } from '@/components/NumberInput';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Checkbox, NativeSelect } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useDeleteView, useSetDefaultView, useTierPlacements, useUpdateView } from '@/data/queries';
import { keepPlaces } from '@/entry/kept-changes';
import { cn } from '@/lib/utils';
import { describeError } from '@/texts/errors';
import { viewsText } from '@/texts/views';
import {
  coverColumns,
  dateColumnOf,
  dateColumns,
  filterChoices,
  filterOps,
  filterValueKind,
  groupableColumns,
  newFilter,
  viewColumns,
  type ViewColumn,
} from './engine';
import { layoutOf } from './layouts';
import { TierEditor } from './TierEditor';

/**
 * The settings of a saved view (spec 3): its name, whether the space opens on it (plan, line 56),
 * sort, filters, grouping (the field of the columns, for a columns view; the tiers, for a tier
 * list), the fields shown and the cover of a gallery or a tier list. Changed here, saved together.
 */
export function ViewSettingsDialog({
  view,
  openedFirst,
  type,
  types,
  open,
  onOpenChange,
  onDeleted,
}: {
  view: View;
  /** Whether the space opens on this view. */
  openedFirst: boolean;
  /** The type of the entries shown, null for every type. */
  type: EntryType | null;
  /** The types of the space, to filter by. */
  types: EntryType[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        {/* Mounted while open: each opening starts from the saved settings. */}
        <SettingsForm
          view={view}
          openedFirst={openedFirst}
          type={type}
          types={types}
          onDone={() => onOpenChange(false)}
          onDeleted={onDeleted}
        />
      </DialogContent>
    </Dialog>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t-2 border-border pt-4">
      <h3 className="text-[15px] font-extrabold">{title}</h3>
      {children}
    </section>
  );
}

function SettingsForm({
  view,
  openedFirst,
  type,
  types,
  onDone,
  onDeleted,
}: {
  view: View;
  openedFirst: boolean;
  type: EntryType | null;
  types: EntryType[];
  onDone: () => void;
  onDeleted: () => void;
}) {
  const update = useUpdateView(view.space_id ?? '');
  const remove = useDeleteView(view.space_id ?? '');
  const setDefault = useSetDefaultView();
  const [name, setName] = useState(view.name);
  const [first, setFirst] = useState(openedFirst);
  const layout = layoutOf(view);
  const [config, setConfig] = useState<ViewConfig>(() =>
    layout === 'tierlist' ? { ...view.config, tiers: [...tiersOf(view.config)] } : view.config,
  );
  const [deleting, setDeleting] = useState(false);
  const placements = useTierPlacements(view.id, layout === 'tierlist');
  const userId = useUserId();
  const columns = viewColumns(type);
  const groupable = groupableColumns(columns);
  const boardColumns = columns.filter((column) => column.def && isBoardKind(column.def.kind));
  const covers = coverColumns(columns);
  const dated = layout === 'timeline' || layout === 'calendar';
  const dates = dateColumns(columns);
  const date = dateColumnOf(columns, config.date_by);
  const newestFirst = config.sort?.key === date.key && config.sort.dir === 'desc';
  const named = name.trim() !== '';
  const tiersNamed = (config.tiers ?? []).every((tier) => tier.label.trim() !== '');

  function change(patch: Partial<ViewConfig>) {
    setConfig((current) => ({ ...current, ...patch }));
  }

  function changeFilter(index: number, filter: ViewFilter) {
    setConfig((current) => ({
      ...current,
      filters: current.filters.map((item, at) => (at === index ? filter : item)),
    }));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!named || !tiersNamed) return;
    const tiers = config.tiers?.map((tier) => ({ ...tier, label: tier.label.trim() }));
    try {
      await update.mutateAsync({ id: view.id, patch: { name, config: { ...config, tiers } } });
      if (view.space_id && first !== openedFirst) {
        await setDefault.mutateAsync({ spaceId: view.space_id, viewId: first ? view.id : null });
      }
      // The entries of a tier taken away wait again, under the tiers.
      const kept = new Set(tiers?.map((tier) => tier.id));
      const orphans = (placements.data ?? []).filter((placement) => !kept.has(placement.tier));
      if (layout === 'tierlist' && orphans.length > 0) {
        const ids = orphans.map((placement) => placement.entry_id);
        keepPlaces(userId, view, [], ids);
      }
      onDone();
    } catch {
      // Shown below from the mutation state.
    }
  }

  async function deleteView() {
    try {
      await remove.mutateAsync(view.id);
      setDeleting(false);
      onDeleted();
    } catch {
      // Shown in the dialog from the mutation state.
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{viewsText.settingsTitle}</DialogTitle>
        <DialogDescription>
          {viewsText.settingsIntro(type?.name ?? viewsText.allTypes.toLowerCase())}
        </DialogDescription>
      </DialogHeader>

      <FormField
        label={viewsText.name}
        htmlFor="view-name"
        problem={named ? undefined : viewsText.problems.name}
      >
        <Input
          id="view-name"
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </FormField>
      {view.space_id && (
        <div className="flex flex-col gap-1">
          <label className="flex min-h-9 items-center gap-3 font-bold">
            <Checkbox
              checked={first}
              aria-describedby="view-first-hint"
              onChange={(event) => setFirst(event.target.checked)}
            />
            {viewsText.openFirst}
          </label>
          <p id="view-first-hint" className="text-sm text-muted-foreground">
            {viewsText.openFirstHint}
          </p>
        </div>
      )}

      {dated ? (
        <Section title={viewsText.dateTitle}>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField
              label={viewsText.dateField}
              htmlFor="view-date"
              hint={viewsText.dateFieldHint}
            >
              <NativeSelect
                id="view-date"
                value={date.key}
                onChange={(event) =>
                  change({
                    date_by: event.target.value,
                    sort: config.sort ? { key: event.target.value, dir: config.sort.dir } : null,
                  })
                }
              >
                {dates.map((column) => (
                  <option key={column.key} value={column.key}>
                    {column.label}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            {layout === 'timeline' && (
              <FormField label={viewsText.timelineOrder} htmlFor="view-timeline-order">
                <NativeSelect
                  id="view-timeline-order"
                  value={newestFirst ? 'desc' : 'asc'}
                  onChange={(event) =>
                    change({
                      sort: event.target.value === 'desc' ? { key: date.key, dir: 'desc' } : null,
                    })
                  }
                >
                  <option value="asc">{viewsText.oldestFirst}</option>
                  <option value="desc">{viewsText.newestFirst}</option>
                </NativeSelect>
              </FormField>
            )}
          </div>
        </Section>
      ) : (
        <Section title={viewsText.sortTitle}>
          <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
            <FormField label={viewsText.sortBy} htmlFor="view-sort">
              <NativeSelect
                id="view-sort"
                value={config.sort?.key ?? ''}
                onChange={(event) =>
                  change({
                    sort: event.target.value
                      ? { key: event.target.value, dir: config.sort?.dir ?? 'asc' }
                      : null,
                  })
                }
              >
                <option value="">{viewsText.defaultSort}</option>
                {columns.map((column) => (
                  <option key={column.key} value={column.key}>
                    {column.label}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label={viewsText.direction} htmlFor="view-sort-dir">
              <NativeSelect
                id="view-sort-dir"
                value={config.sort?.dir ?? 'asc'}
                disabled={!config.sort}
                onChange={(event) =>
                  config.sort &&
                  change({
                    sort: {
                      key: config.sort.key,
                      dir: event.target.value === 'desc' ? 'desc' : 'asc',
                    },
                  })
                }
              >
                <option value="asc">{viewsText.ascending}</option>
                <option value="desc">{viewsText.descending}</option>
              </NativeSelect>
            </FormField>
          </div>
        </Section>
      )}

      <Section title={viewsText.filtersTitle}>
        <p className="text-sm text-muted-foreground">
          {config.filters.length === 0 ? viewsText.noFilter : viewsText.filtersIntro}
        </p>
        {config.filters.length > 0 && (
          <ul className="flex flex-col gap-2">
            {config.filters.map((filter, index) => (
              <FilterRow
                // Filters have no id: the position is theirs while the dialog is open.
                key={index}
                index={index + 1}
                filter={filter}
                columns={columns}
                types={types}
                onChange={(next) => changeFilter(index, next)}
                onRemove={() =>
                  change({ filters: config.filters.filter((_item, at) => at !== index) })
                }
              />
            ))}
          </ul>
        )}
        {config.filters.length < MAX_VIEW_FILTERS && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => {
              const first = columns[0];
              if (first) change({ filters: [...config.filters, newFilter(first)] });
            }}
          >
            <Plus aria-hidden="true" className="size-4" />
            {viewsText.addFilter}
          </Button>
        )}
      </Section>

      {layout === 'board' && (
        <Section title={viewsText.columnsTitle}>
          <FormField
            label={viewsText.boardField}
            htmlFor="view-board-field"
            hint={boardColumns.length === 0 ? viewsText.boardNeedsField : viewsText.boardFieldHint}
            className="max-w-80"
          >
            <NativeSelect
              id="view-board-field"
              value={
                boardColumns.some((column) => column.key === config.group_by)
                  ? (config.group_by ?? '')
                  : ''
              }
              onChange={(event) => change({ group_by: event.target.value || null })}
            >
              {!boardColumns.some((column) => column.key === config.group_by) && (
                <option value="">—</option>
              )}
              {boardColumns.map((column) => (
                <option key={column.key} value={column.key}>
                  {column.label}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </Section>
      )}

      {layout === 'tierlist' && (
        <Section title={viewsText.tiersTitle}>
          <TierEditor tiers={config.tiers ?? []} onChange={(tiers) => change({ tiers })} />
          {!tiersNamed && <Problem>{viewsText.problems.tierName}</Problem>}
        </Section>
      )}

      {(layout === 'table' || layout === 'gallery') && (
        <Section title={viewsText.groupTitle}>
          <FormField label={viewsText.groupBy} htmlFor="view-group" className="max-w-80">
            <NativeSelect
              id="view-group"
              value={config.group_by ?? ''}
              onChange={(event) => change({ group_by: event.target.value || null })}
            >
              <option value="">{viewsText.noGroup}</option>
              {groupable.map((column) => (
                <option key={column.key} value={column.key}>
                  {column.label}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </Section>
      )}

      {layout !== 'tierlist' && layout !== 'calendar' && (
        <Section title={viewsText.shownTitle}>
          <p className="text-sm text-muted-foreground">{viewsText.shownIntro}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {columns
              .filter((column) => column.key !== '$title')
              .map((column) => (
                <label key={column.key} className="flex min-h-9 items-center gap-3 font-bold">
                  <Checkbox
                    checked={!config.hidden.includes(column.key)}
                    onChange={(event) =>
                      change({
                        hidden: event.target.checked
                          ? config.hidden.filter((key) => key !== column.key)
                          : [...config.hidden, column.key],
                      })
                    }
                  />
                  {column.label}
                </label>
              ))}
          </div>
        </Section>
      )}

      {(layout === 'gallery' || layout === 'tierlist') && (
        <Section title={viewsText.coverTitle}>
          <FormField
            label={viewsText.cover}
            htmlFor="view-cover"
            hint={viewsText.coverHint}
            className="max-w-80"
          >
            <NativeSelect
              id="view-cover"
              value={config.cover ?? ''}
              onChange={(event) => change({ cover: event.target.value || null })}
            >
              <option value="">{viewsText.noCover}</option>
              {covers.map((column) => (
                <option key={column.key} value={column.key}>
                  {column.label}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </Section>
      )}

      {update.isError && <Problem>{describeError(update.error)}</Problem>}
      {setDefault.isError && <Problem>{describeError(setDefault.error)}</Problem>}
      <DialogFooter className="items-center sm:justify-between">
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            remove.reset();
            setDeleting(true);
          }}
        >
          <Trash2 aria-hidden="true" className="size-5" />
          {viewsText.delete}
        </Button>
        <Button
          type="submit"
          disabled={!named || !tiersNamed || update.isPending || setDefault.isPending}
        >
          {update.isPending || setDefault.isPending ? viewsText.saving : viewsText.save}
        </Button>
      </DialogFooter>

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={viewsText.deleteConfirmTitle(view.name)}
        body={viewsText.deleteConfirmBody}
        confirmLabel={viewsText.deleteConfirm}
        busy={remove.isPending}
        problem={remove.isError ? describeError(remove.error) : undefined}
        onConfirm={() => void deleteView()}
      />
    </form>
  );
}

function opLabel(column: ViewColumn, op: FilterOp): string {
  if ((op === 'gte' || op === 'lte') && filterValueKind(column, op) === 'date') {
    return viewsText.dateOps[op];
  }
  return viewsText.ops[op];
}

function FilterRow({
  index,
  filter,
  columns,
  types,
  onChange,
  onRemove,
}: {
  index: number;
  filter: ViewFilter;
  columns: ViewColumn[];
  types: EntryType[];
  onChange: (filter: ViewFilter) => void;
  onRemove: () => void;
}) {
  const column = columns.find((candidate) => candidate.key === filter.key);
  const ops = column ? filterOps(column) : [];
  const valueKind = column && ops.includes(filter.op) ? filterValueKind(column, filter.op) : 'none';
  const id = `view-filter-${index}`;

  let value: ReactNode = null;
  if (valueKind === 'text') {
    value = (
      <Input
        aria-label={viewsText.filterValue(index)}
        className="sm:max-w-56"
        value={typeof filter.value === 'string' ? filter.value : ''}
        onChange={(event) => onChange({ ...filter, value: event.target.value })}
      />
    );
  } else if (valueKind === 'number') {
    value = (
      <NumberInput
        aria-label={viewsText.filterValue(index)}
        className="sm:max-w-32"
        value={typeof filter.value === 'number' ? filter.value : undefined}
        onValueChange={(next) =>
          onChange(
            next === undefined ? { key: filter.key, op: filter.op } : { ...filter, value: next },
          )
        }
      />
    );
  } else if (valueKind === 'date') {
    value = (
      <Input
        type="date"
        aria-label={viewsText.filterValue(index)}
        className="sm:max-w-48"
        value={typeof filter.value === 'string' ? filter.value : ''}
        onChange={(event) => onChange({ ...filter, value: event.target.value })}
      />
    );
  } else if (valueKind === 'choices' && column) {
    const chosen = Array.isArray(filter.value) ? filter.value : [];
    value = (
      <div
        role="group"
        aria-label={viewsText.filterValue(index)}
        className="flex flex-wrap gap-1.5 sm:basis-full"
      >
        {filterChoices(column, types).map((choice) => {
          const on = chosen.includes(choice.value);
          return (
            <button
              key={choice.value}
              type="button"
              aria-pressed={on}
              onClick={() =>
                onChange({
                  ...filter,
                  value: on
                    ? chosen.filter((item) => item !== choice.value)
                    : [...chosen, choice.value],
                })
              }
              className={cn(
                'min-h-9 rounded-full border-2 px-3 text-[14px] font-extrabold',
                on
                  ? 'border-primary bg-accent text-accent-foreground'
                  : 'border-border-strong text-sidebar-foreground hover:bg-secondary',
              )}
            >
              {choice.label}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <li className="relative flex flex-col gap-2 rounded-xl border-2 border-border-strong p-3 pr-14 sm:flex-row sm:flex-wrap sm:items-center">
      <NativeSelect
        id={`${id}-field`}
        aria-label={viewsText.filterField(index)}
        className="sm:max-w-56"
        value={filter.key}
        onChange={(event) => {
          const next = columns.find((candidate) => candidate.key === event.target.value);
          if (next) onChange(newFilter(next));
        }}
      >
        {!column && <option value={filter.key}>{filter.key}</option>}
        {columns.map((candidate) => (
          <option key={candidate.key} value={candidate.key}>
            {candidate.label}
          </option>
        ))}
      </NativeSelect>
      {column && (
        <NativeSelect
          id={`${id}-op`}
          aria-label={viewsText.filterOp(index)}
          className="sm:max-w-48"
          value={filter.op}
          onChange={(event) => {
            const op = event.target.value as FilterOp;
            // The value stays while it still fits the condition.
            const keep = filterValueKind(column, op) === valueKind;
            onChange(keep ? { ...filter, op } : { key: filter.key, op });
          }}
        >
          {ops.map((op) => (
            <option key={op} value={op}>
              {opLabel(column, op)}
            </option>
          ))}
        </NativeSelect>
      )}
      {value}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="absolute top-2 right-2"
        aria-label={viewsText.removeFilter(index)}
        title={viewsText.removeFilter(index)}
        onClick={onRemove}
      >
        <X aria-hidden="true" className="size-5" />
      </Button>
    </li>
  );
}
