import {
  BLOCK_LIMITS,
  blockAttrs,
  COLUMN_KINDS,
  columnId,
  CHORD_INSTRUMENTS,
  GRID_COUNTS,
  NOTATION_FORMATS,
  type ChordInstrument,
  type NotationFormat,
  GRID_SOUNDS,
  gridHasSound,
  readBlock,
  type GridCount,
  type GridRow,
  type GridSound,
  type Block,
  type Cell,
  type Column,
  type ColumnKind,
  type Section,
  type Step,
} from '@damdipedia/shared';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { useDeferredValue, useState, type FormEvent, type ReactNode } from 'react';
import { FormField } from '@/components/common';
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
import { Checkbox, NativeSelect, Textarea } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { blocksText } from '@/texts/blocks';
import { GridCells } from './GridCells';
import { NotationDisplay } from './NotationDisplay';
import { blockName } from './starter';

type Of<K extends Block['kind']> = Extract<Block, { kind: K }>;

/** A block changed in its window and saved at once: what it holds first, its settings folded. */
export function BlockDialog({
  open,
  onOpenChange,
  block,
  settingsOpen = false,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  block: Block;
  /** The settings unfolded: a block of a template, set before it is filled. */
  settingsOpen?: boolean;
  onSave: (block: Block) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        {/* Mounted while open: each opening starts from the block as saved. */}
        {open && <BlockForm block={block} settingsOpen={settingsOpen} onSave={onSave} />}
      </DialogContent>
    </Dialog>
  );
}

/** The list with the item at `index` moved by `offset`. */
function moved<T>(list: readonly T[], index: number, offset: -1 | 1): T[] {
  const other = index + offset;
  if (other < 0 || other >= list.length) return [...list];
  const next = [...list];
  [next[index], next[other]] = [next[other] as T, next[index] as T];
  return next;
}

/** At least one line to fill: an empty table or list opens with one. */
function opened(block: Block): Block {
  if (block.kind === 'table' && block.data.rows.length === 0) {
    return { ...block, data: { rows: [{}] } };
  }
  if (block.kind === 'steps' && block.data.steps.length === 0) {
    return { ...block, data: { steps: [{ text: '', minutes: null, done: false }] } };
  }
  return block;
}

/** What is saved: texts trimmed, empty lines left out, cells of removed columns dropped. */
function cleaned(block: Block): Block {
  const title = block.config.title.trim();
  switch (block.kind) {
    case 'table': {
      const columns = block.config.columns.map((column) => ({
        ...column,
        label: column.label.trim() || blocksText.newColumn,
        unit: column.kind === 'number' ? column.unit?.trim() || null : null,
      }));
      const rows = block.data.rows
        .map((row) => {
          const kept: Record<string, Cell> = {};
          for (const column of columns) {
            const value = row[column.id];
            if (typeof value === 'string' && value.trim() !== '') kept[column.id] = value.trim();
            else if (typeof value === 'number' || value === true) kept[column.id] = value;
          }
          return kept;
        })
        .filter((row) => Object.keys(row).length > 0);
      return { kind: 'table', config: { title, columns }, data: { rows } };
    }
    case 'sections':
      return {
        kind: 'sections',
        config: {
          title,
          line_label: block.config.line_label?.trim() || null,
          text_label: block.config.text_label?.trim() || null,
          repeats: block.config.repeats,
        },
        data: {
          sections: block.data.sections.map((section) => ({
            name: section.name.trim(),
            line: section.line.trim(),
            text: section.text.replace(/\s+$/, ''),
            repeat: block.config.repeats ? section.repeat : 1,
          })),
        },
      };
    case 'steps':
      return {
        kind: 'steps',
        config: { title, durations: block.config.durations },
        data: {
          steps: block.data.steps
            .map((step) => ({
              ...step,
              text: step.text.trim(),
              minutes: block.config.durations ? step.minutes : null,
            }))
            .filter((step) => step.text !== ''),
        },
      };
    case 'grid': {
      const rows = block.config.rows.map((row, index) => ({
        ...row,
        label: row.label.trim() || `${blocksText.newGridRow} ${index + 1}`,
      }));
      // Read back as stored: cells of removed lines, or beyond the grid, are dropped.
      return readBlock(blockAttrs({ ...block, config: { ...block.config, title, rows } })) ?? block;
    }
    case 'notation':
      return {
        ...block,
        config: { ...block.config, title },
        data: { text: block.data.text.replace(/\s+$/, '') },
      };
  }
}

function BlockForm({
  block: saved,
  settingsOpen,
  onSave,
}: {
  block: Block;
  settingsOpen: boolean;
  onSave: (block: Block) => void;
}) {
  const [block, setBlock] = useState<Block>(() => opened(saved));

  function save(event: FormEvent) {
    event.preventDefault();
    onSave(cleaned(block));
  }

  let body: ReactNode;
  let settings: ReactNode;
  switch (block.kind) {
    case 'table':
      body = <TableRows block={block} onChange={setBlock} />;
      settings = <TableSettings block={block} onChange={setBlock} />;
      break;
    case 'sections':
      body = <SectionList block={block} onChange={setBlock} />;
      settings = <SectionsSettings block={block} onChange={setBlock} />;
      break;
    case 'steps':
      body = <StepList block={block} onChange={setBlock} />;
      settings = (
        <label className="flex items-center gap-3 font-bold">
          <Checkbox
            checked={block.config.durations}
            onChange={(event) =>
              setBlock({ ...block, config: { ...block.config, durations: event.target.checked } })
            }
          />
          {blocksText.stepsDurations}
        </label>
      );
      break;
    case 'grid':
      body = <GridBody block={block} onChange={setBlock} />;
      settings = <GridSettings block={block} onChange={setBlock} />;
      break;
    case 'notation':
      body = <NotationBody block={block} onChange={setBlock} />;
      settings = null;
      break;
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{blocksText.editTitle(blockName(saved))}</DialogTitle>
        <DialogDescription>{blocksText.editIntro}</DialogDescription>
      </DialogHeader>
      <div className="flex max-h-[60vh] flex-col gap-5 overflow-y-auto pr-1">
        {body}
        <details open={settingsOpen} className="rounded-xl border-2 border-border p-3">
          <summary className="cursor-pointer font-extrabold">{blocksText.settings}</summary>
          <div className="mt-4 flex flex-col gap-4">
            <FormField label={blocksText.title} htmlFor="block-title">
              <Input
                id="block-title"
                maxLength={BLOCK_LIMITS.title}
                value={block.config.title}
                onChange={(event) =>
                  setBlock({
                    ...block,
                    config: { ...block.config, title: event.target.value },
                  } as Block)
                }
              />
            </FormField>
            {settings}
          </div>
        </details>
      </div>
      <DialogFooter>
        <Button type="submit">{blocksText.save}</Button>
      </DialogFooter>
    </form>
  );
}

function RowActions({
  what,
  index,
  count,
  removeLabel,
  onMove,
  onRemove,
}: {
  what: string;
  index: number;
  count: number;
  removeLabel: string;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <span className="flex shrink-0 gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={blocksText.moveUp(what)}
        disabled={index === 0}
        onClick={() => onMove(-1)}
      >
        <ArrowUp aria-hidden="true" className="size-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={blocksText.moveDown(what)}
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      >
        <ArrowDown aria-hidden="true" className="size-4" />
      </Button>
      <Button type="button" variant="ghost" size="icon" aria-label={removeLabel} onClick={onRemove}>
        <X aria-hidden="true" className="size-4" />
      </Button>
    </span>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="outline" size="sm" className="self-start" onClick={onClick}>
      <Plus aria-hidden="true" className="size-4" />
      {label}
    </Button>
  );
}

// Table -------------------------------------------------------------------------------------------

function CellInput({
  column,
  row,
  value,
  onChange,
}: {
  column: Column;
  row: number;
  value: Cell | undefined;
  onChange: (value: Cell | undefined) => void;
}) {
  const label = blocksText.cell(column.label || blocksText.newColumn, row);
  switch (column.kind) {
    case 'checkbox':
      return (
        <Checkbox
          className="size-6"
          aria-label={label}
          checked={value === true}
          onChange={(event) => onChange(event.target.checked || undefined)}
        />
      );
    case 'number':
      return (
        <NumberInput
          aria-label={label}
          className="h-10 min-w-20"
          value={typeof value === 'number' ? value : undefined}
          onValueChange={onChange}
        />
      );
    case 'text':
      return (
        <Input
          aria-label={label}
          className="h-10 min-w-28"
          maxLength={BLOCK_LIMITS.cell}
          value={typeof value === 'string' ? value : value === undefined ? '' : String(value)}
          onChange={(event) => onChange(event.target.value)}
        />
      );
  }
}

function TableRows({ block, onChange }: { block: Of<'table'>; onChange: (block: Block) => void }) {
  const { columns } = block.config;
  const { rows } = block.data;
  const setRows = (next: Array<Record<string, Cell>>) =>
    onChange({ ...block, data: { rows: next } });

  if (columns.length === 0) {
    return <p className="text-muted-foreground">{blocksText.noColumns}</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-1">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.id} scope="col" className="px-1 text-left text-sm font-extrabold">
                  {column.label}
                  {column.unit && (
                    <span className="font-bold text-muted-foreground"> ({column.unit})</span>
                  )}
                </th>
              ))}
              <th aria-hidden="true" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              // Rows have no id: their place is theirs while the window is open.
              <tr key={index} aria-label={blocksText.row(index + 1)}>
                {columns.map((column) => (
                  <td key={column.id}>
                    <CellInput
                      column={column}
                      row={index + 1}
                      value={row[column.id]}
                      onChange={(value) => {
                        const next = { ...row };
                        if (value === undefined) delete next[column.id];
                        else next[column.id] = value;
                        setRows(rows.map((other, at) => (at === index ? next : other)));
                      }}
                    />
                  </td>
                ))}
                <td>
                  <RowActions
                    what={blocksText.row(index + 1)}
                    index={index}
                    count={rows.length}
                    removeLabel={blocksText.removeRow(index + 1)}
                    onMove={(offset) => setRows(moved(rows, index, offset))}
                    onRemove={() => setRows(rows.filter((_row, at) => at !== index))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length < BLOCK_LIMITS.rows && (
        <AddButton label={blocksText.addRow} onClick={() => setRows([...rows, {}])} />
      )}
    </div>
  );
}

function TableSettings({
  block,
  onChange,
}: {
  block: Of<'table'>;
  onChange: (block: Block) => void;
}) {
  const { columns } = block.config;
  const setColumns = (next: Column[]) =>
    onChange({ ...block, config: { ...block.config, columns: next } });
  const change = (index: number, patch: Partial<Column>) =>
    setColumns(columns.map((column, at) => (at === index ? { ...column, ...patch } : column)));

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-[15px] font-extrabold">{blocksText.columns}</legend>
      <ol className="flex flex-col gap-3">
        {columns.map((column, index) => {
          const id = `block-column-${column.id}`;
          const name = column.label || blocksText.newColumn;
          return (
            <li key={column.id} className="flex flex-wrap items-end gap-3">
              <FormField
                label={blocksText.columnLabel}
                htmlFor={`${id}-label`}
                className="min-w-40 flex-1"
              >
                <Input
                  id={`${id}-label`}
                  maxLength={BLOCK_LIMITS.label}
                  value={column.label}
                  onChange={(event) => change(index, { label: event.target.value })}
                />
              </FormField>
              <FormField label={blocksText.columnKind} htmlFor={`${id}-kind`} className="w-40">
                <NativeSelect
                  id={`${id}-kind`}
                  value={column.kind}
                  onChange={(event) => change(index, { kind: event.target.value as ColumnKind })}
                >
                  {COLUMN_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {blocksText.columnKinds[kind]}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              {column.kind === 'number' && (
                <FormField label={blocksText.columnUnit} htmlFor={`${id}-unit`} className="w-24">
                  <Input
                    id={`${id}-unit`}
                    maxLength={BLOCK_LIMITS.unit}
                    value={column.unit ?? ''}
                    onChange={(event) => change(index, { unit: event.target.value })}
                  />
                </FormField>
              )}
              <span className="pb-1">
                <RowActions
                  what={name}
                  index={index}
                  count={columns.length}
                  removeLabel={blocksText.removeColumn(name)}
                  onMove={(offset) => setColumns(moved(columns, index, offset))}
                  onRemove={() => setColumns(columns.filter((_column, at) => at !== index))}
                />
              </span>
            </li>
          );
        })}
      </ol>
      {columns.length < BLOCK_LIMITS.columns && (
        <AddButton
          label={blocksText.addColumn}
          onClick={() => {
            const label = `${blocksText.newColumn} ${columns.length + 1}`;
            setColumns([
              ...columns,
              {
                id: columnId(
                  label,
                  columns.map((column) => column.id),
                ),
                label,
                kind: 'text',
                unit: null,
              },
            ]);
          }}
        />
      )}
    </fieldset>
  );
}

// Sections ----------------------------------------------------------------------------------------

function SectionList({
  block,
  onChange,
}: {
  block: Of<'sections'>;
  onChange: (block: Block) => void;
}) {
  const { line_label, text_label, repeats } = block.config;
  const { sections } = block.data;
  const setSections = (next: Section[]) => onChange({ ...block, data: { sections: next } });
  const change = (index: number, patch: Partial<Section>) =>
    setSections(sections.map((section, at) => (at === index ? { ...section, ...patch } : section)));

  return (
    <div className="flex flex-col gap-3">
      <ol className="flex flex-col gap-3">
        {sections.map((section, index) => {
          const number = index + 1;
          const id = `block-section-${number}`;
          return (
            <li
              // Sections have no id: their place is theirs while the window is open.
              key={index}
              aria-label={blocksText.section(number)}
              className="flex flex-col gap-3 rounded-xl border-2 border-border p-3"
            >
              <div className="flex flex-wrap items-end gap-3">
                <FormField label={blocksText.sectionName} htmlFor={`${id}-name`} className="w-44">
                  <Input
                    id={`${id}-name`}
                    maxLength={BLOCK_LIMITS.name}
                    value={section.name}
                    onChange={(event) => change(index, { name: event.target.value })}
                  />
                </FormField>
                {line_label && (
                  <FormField label={line_label} htmlFor={`${id}-line`} className="min-w-48 flex-1">
                    <Input
                      id={`${id}-line`}
                      className="font-mono"
                      maxLength={BLOCK_LIMITS.line}
                      value={section.line}
                      onChange={(event) => change(index, { line: event.target.value })}
                    />
                  </FormField>
                )}
                {repeats && (
                  <FormField
                    label={blocksText.sectionRepeat}
                    htmlFor={`${id}-repeat`}
                    className="w-28"
                  >
                    <NumberInput
                      id={`${id}-repeat`}
                      value={section.repeat}
                      onValueChange={(value) =>
                        change(index, {
                          repeat: Math.min(
                            BLOCK_LIMITS.repeat,
                            Math.max(1, Math.round(value ?? 1)),
                          ),
                        })
                      }
                    />
                  </FormField>
                )}
                <span className="pb-1">
                  <RowActions
                    what={blocksText.section(number)}
                    index={index}
                    count={sections.length}
                    removeLabel={blocksText.removeSection(number)}
                    onMove={(offset) => setSections(moved(sections, index, offset))}
                    onRemove={() => setSections(sections.filter((_section, at) => at !== index))}
                  />
                </span>
              </div>
              {text_label && (
                <FormField label={text_label} htmlFor={`${id}-text`}>
                  <Textarea
                    id={`${id}-text`}
                    rows={3}
                    maxLength={BLOCK_LIMITS.text}
                    value={section.text}
                    onChange={(event) => change(index, { text: event.target.value })}
                  />
                </FormField>
              )}
            </li>
          );
        })}
      </ol>
      {sections.length < BLOCK_LIMITS.sections && (
        <AddButton
          label={blocksText.addSection}
          onClick={() =>
            setSections([
              ...sections,
              { name: blocksText.newSection, line: '', text: '', repeat: 1 },
            ])
          }
        />
      )}
    </div>
  );
}

function SectionsSettings({
  block,
  onChange,
}: {
  block: Of<'sections'>;
  onChange: (block: Block) => void;
}) {
  const set = (patch: Partial<Of<'sections'>['config']>) =>
    onChange({ ...block, config: { ...block.config, ...patch } });
  return (
    <>
      <FormField label={blocksText.sectionsLine} htmlFor="block-line-label">
        <Input
          id="block-line-label"
          maxLength={BLOCK_LIMITS.label}
          aria-describedby="block-line-hint"
          value={block.config.line_label ?? ''}
          onChange={(event) => set({ line_label: event.target.value })}
        />
      </FormField>
      <p id="block-line-hint" className="-mt-2 text-sm text-muted-foreground">
        {blocksText.sectionsLineHint}
      </p>
      <FormField label={blocksText.sectionsText} htmlFor="block-text-label">
        <Input
          id="block-text-label"
          maxLength={BLOCK_LIMITS.label}
          aria-describedby="block-text-hint"
          value={block.config.text_label ?? ''}
          onChange={(event) => set({ text_label: event.target.value })}
        />
      </FormField>
      <p id="block-text-hint" className="-mt-2 text-sm text-muted-foreground">
        {blocksText.sectionsTextHint}
      </p>
      <label className="flex items-center gap-3 font-bold">
        <Checkbox
          checked={block.config.repeats}
          onChange={(event) => set({ repeats: event.target.checked })}
        />
        {blocksText.sectionsRepeats}
      </label>
    </>
  );
}

// Steps -------------------------------------------------------------------------------------------

function StepList({ block, onChange }: { block: Of<'steps'>; onChange: (block: Block) => void }) {
  const { durations } = block.config;
  const { steps } = block.data;
  const setSteps = (next: Step[]) => onChange({ ...block, data: { steps: next } });
  const change = (index: number, patch: Partial<Step>) =>
    setSteps(steps.map((step, at) => (at === index ? { ...step, ...patch } : step)));

  return (
    <div className="flex flex-col gap-3">
      <ol className="flex flex-col gap-3">
        {steps.map((step, index) => {
          const number = index + 1;
          const id = `block-step-${number}`;
          return (
            <li
              // Steps have no id: their place is theirs while the window is open.
              key={index}
              aria-label={blocksText.step(number)}
              className="flex flex-wrap items-end gap-3"
            >
              <span className="w-6 pb-2.5 font-extrabold text-muted-foreground tabular-nums">
                {number}.
              </span>
              <FormField
                label={blocksText.stepText}
                htmlFor={`${id}-text`}
                className="min-w-48 flex-1"
              >
                <Input
                  id={`${id}-text`}
                  maxLength={BLOCK_LIMITS.step}
                  value={step.text}
                  onChange={(event) => change(index, { text: event.target.value })}
                />
              </FormField>
              {durations && (
                <FormField
                  label={blocksText.stepMinutes}
                  htmlFor={`${id}-minutes`}
                  className="w-24"
                >
                  <NumberInput
                    id={`${id}-minutes`}
                    value={step.minutes ?? undefined}
                    onValueChange={(value) =>
                      change(index, {
                        minutes:
                          value === undefined
                            ? null
                            : Math.min(BLOCK_LIMITS.minutes, Math.max(0, value)),
                      })
                    }
                  />
                </FormField>
              )}
              <span className="pb-1">
                <RowActions
                  what={blocksText.step(number)}
                  index={index}
                  count={steps.length}
                  removeLabel={blocksText.removeStep(number)}
                  onMove={(offset) => setSteps(moved(steps, index, offset))}
                  onRemove={() => setSteps(steps.filter((_step, at) => at !== index))}
                />
              </span>
            </li>
          );
        })}
      </ol>
      {steps.length < BLOCK_LIMITS.steps && (
        <AddButton
          label={blocksText.addStep}
          onClick={() => setSteps([...steps, { text: '', minutes: null, done: false }])}
        />
      )}
    </div>
  );
}

// Grid --------------------------------------------------------------------------------------------

function GridBody({ block, onChange }: { block: Of<'grid'>; onChange: (block: Block) => void }) {
  if (block.config.rows.length === 0) {
    return <p className="text-sm text-muted-foreground">{blocksText.gridEmpty}</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      {gridHasSound(block) && (
        <FormField label={blocksText.tempo} htmlFor="block-tempo" className="w-40">
          <NumberInput
            id="block-tempo"
            value={block.data.tempo}
            onValueChange={(tempo) =>
              onChange({
                ...block,
                data: {
                  ...block.data,
                  tempo: Math.min(
                    BLOCK_LIMITS.tempoMax,
                    Math.max(BLOCK_LIMITS.tempoMin, Math.round(tempo ?? 90)),
                  ),
                },
              })
            }
          />
        </FormField>
      )}
      <GridCells block={block} onChange={onChange} />
    </div>
  );
}

/** A whole number between bounds, from what was typed; the current value when empty. */
function bounded(value: number | undefined, min: number, max: number, current: number): number {
  return value === undefined ? current : Math.min(max, Math.max(min, Math.round(value)));
}

function GridSettings({
  block,
  onChange,
}: {
  block: Of<'grid'>;
  onChange: (block: Block) => void;
}) {
  const { rows } = block.config;
  const setConfig = (patch: Partial<Of<'grid'>['config']>) =>
    onChange({ ...block, config: { ...block.config, ...patch } });
  const setRows = (next: GridRow[]) => setConfig({ rows: next });
  const change = (index: number, patch: Partial<GridRow>) =>
    setRows(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));

  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-[15px] font-extrabold">{blocksText.gridRows}</legend>
        <ol className="flex flex-col gap-3">
          {rows.map((row, index) => {
            const id = `block-grid-${row.id}`;
            const name = row.label || blocksText.newGridRow;
            return (
              <li key={row.id} className="flex flex-wrap items-end gap-3">
                <FormField
                  label={blocksText.gridRowLabel}
                  htmlFor={`${id}-label`}
                  className="min-w-40 flex-1"
                >
                  <Input
                    id={`${id}-label`}
                    maxLength={BLOCK_LIMITS.label}
                    value={row.label}
                    onChange={(event) => change(index, { label: event.target.value })}
                  />
                </FormField>
                <FormField label={blocksText.gridRowSound} htmlFor={`${id}-sound`} className="w-36">
                  <NativeSelect
                    id={`${id}-sound`}
                    value={row.sound ?? ''}
                    onChange={(event) =>
                      change(index, { sound: (event.target.value || null) as GridSound | null })
                    }
                  >
                    <option value="">{blocksText.silent}</option>
                    {GRID_SOUNDS.map((sound) => (
                      <option key={sound} value={sound}>
                        {blocksText.sounds[sound]}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
                <span className="pb-1">
                  <RowActions
                    what={blocksText.gridRow(name)}
                    index={index}
                    count={rows.length}
                    removeLabel={blocksText.removeGridRow(name)}
                    onMove={(offset) => setRows(moved(rows, index, offset))}
                    onRemove={() => setRows(rows.filter((_row, at) => at !== index))}
                  />
                </span>
              </li>
            );
          })}
        </ol>
        {rows.length < BLOCK_LIMITS.gridRows && (
          <AddButton
            label={blocksText.addRow}
            onClick={() => {
              const label = `${blocksText.newGridRow} ${rows.length + 1}`;
              setRows([
                ...rows,
                {
                  id: columnId(
                    label,
                    rows.map((row) => row.id),
                  ),
                  label,
                  sound: null,
                },
              ]);
            }}
          />
        )}
      </fieldset>
      <div className="flex flex-wrap gap-3">
        <FormField label={blocksText.count} htmlFor="block-grid-count" className="w-56">
          <NativeSelect
            id="block-grid-count"
            value={block.config.count}
            onChange={(event) => {
              const count = event.target.value as GridCount;
              setConfig(
                count === 'days' ? { count, group: 7, cells: 7 } : { count, group: 4, cells: 16 },
              );
            }}
          >
            {GRID_COUNTS.map((count) => (
              <option key={count} value={count}>
                {blocksText.counts[count]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label={blocksText.cells} htmlFor="block-grid-cells" className="w-36">
          <NumberInput
            id="block-grid-cells"
            value={block.config.cells}
            onValueChange={(value) =>
              setConfig({ cells: bounded(value, 1, BLOCK_LIMITS.cells, block.config.cells) })
            }
          />
        </FormField>
        {block.config.count === 'beats' && (
          <FormField label={blocksText.group} htmlFor="block-grid-group" className="w-36">
            <NumberInput
              id="block-grid-group"
              value={block.config.group}
              onValueChange={(value) =>
                setConfig({ group: bounded(value, 1, BLOCK_LIMITS.group, block.config.group) })
              }
            />
          </FormField>
        )}
      </div>
    </div>
  );
}

// Notation ----------------------------------------------------------------------------------------

/** The format first: it says what to type, and the preview shows the text as the entry will. */
function NotationBody({
  block,
  onChange,
}: {
  block: Of<'notation'>;
  onChange: (block: Block) => void;
}) {
  const { format, instrument } = block.config;
  const preview = useDeferredValue(block);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3">
        <FormField label={blocksText.format} htmlFor="block-notation-format" className="w-60">
          <NativeSelect
            id="block-notation-format"
            value={format}
            onChange={(event) =>
              onChange({
                ...block,
                config: { ...block.config, format: event.target.value as NotationFormat },
              })
            }
          >
            {NOTATION_FORMATS.map((option) => (
              <option key={option} value={option}>
                {blocksText.formats[option]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        {format === 'chords' && (
          <FormField
            label={blocksText.instrument}
            htmlFor="block-notation-instrument"
            className="w-40"
          >
            <NativeSelect
              id="block-notation-instrument"
              value={instrument}
              onChange={(event) =>
                onChange({
                  ...block,
                  config: { ...block.config, instrument: event.target.value as ChordInstrument },
                })
              }
            >
              {CHORD_INSTRUMENTS.map((option) => (
                <option key={option} value={option}>
                  {blocksText.instruments[option]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        )}
      </div>
      <FormField label={blocksText.notationText} htmlFor="block-notation-text">
        <Textarea
          id="block-notation-text"
          rows={format === 'chords' ? 3 : 9}
          spellCheck={false}
          maxLength={BLOCK_LIMITS.notation}
          className="font-mono text-sm"
          value={block.data.text}
          onChange={(event) => onChange({ ...block, data: { text: event.target.value } })}
        />
        <p className="text-sm text-muted-foreground">{blocksText.formatHints[format]}</p>
      </FormField>
      {format !== 'monospace' && preview.data.text.trim() !== '' && (
        <section aria-label={blocksText.preview} className="flex flex-col gap-2">
          <p className="text-[15px] font-extrabold">{blocksText.preview}</p>
          <div className="rounded-xl border-2 border-border p-3">
            <NotationDisplay block={preview} />
          </div>
        </section>
      )}
    </div>
  );
}
