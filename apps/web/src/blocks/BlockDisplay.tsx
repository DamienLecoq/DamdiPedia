import {
  cellText,
  minutesText,
  sectionHeading,
  totalMinutes,
  type Block,
} from '@damdipedia/shared';
import { Checkbox } from '@/components/ui/form-controls';
import { cn } from '@/lib/utils';
import { blocksText } from '@/texts/blocks';

type Of<K extends Block['kind']> = Extract<Block, { kind: K }>;

/**
 * A block as it reads (spec 10.4): what it holds, nothing more. Steps can be ticked from here when
 * `onToggleStep` is given: the only change made without opening the block.
 */
export function BlockDisplay({
  block,
  onToggleStep,
}: {
  block: Block;
  onToggleStep?: (index: number, done: boolean) => void;
}) {
  switch (block.kind) {
    case 'table':
      return <TableDisplay block={block} />;
    case 'sections':
      return <SectionsDisplay block={block} />;
    case 'steps':
      return <StepsDisplay block={block} onToggle={onToggleStep} />;
  }
}

function Empty() {
  return <p className="text-sm text-muted-foreground">{blocksText.empty}</p>;
}

function TableDisplay({ block }: { block: Of<'table'> }) {
  const { columns } = block.config;
  const rows = block.data.rows.filter((row) =>
    columns.some((column) => cellText(column, row[column.id]) !== ''),
  );
  if (columns.length === 0 || rows.length === 0) {
    return (
      <>
        {columns.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {columns.map((column) => column.label).join(' · ')}
          </p>
        )}
        <Empty />
      </>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[15px]">
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.id}
                scope="col"
                className="border-b-2 border-border px-2 py-1.5 text-left font-extrabold"
              >
                {column.label}
                {column.unit && (
                  <span className="font-bold text-muted-foreground"> ({column.unit})</span>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            // Rows have no id: their place is theirs while the block is shown.
            <tr key={index} className="border-b border-border last:border-b-0">
              {columns.map((column) => (
                <td
                  key={column.id}
                  className={cn('px-2 py-1.5', column.kind === 'number' && 'tabular-nums')}
                >
                  {column.kind === 'number' && typeof row[column.id] === 'number'
                    ? String(row[column.id]).replace('.', ',')
                    : cellText(column, row[column.id])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SectionsDisplay({ block }: { block: Of<'sections'> }) {
  const { line_label, text_label, repeats } = block.config;
  const { sections } = block.data;
  if (sections.length === 0) return <Empty />;
  const filled = sections.some((section) => section.line.trim() || section.text.trim());
  if (!filled) {
    return (
      <p className="text-[15px]">
        {sections.map((section) => sectionHeading(section, repeats)).join(' · ')}
        <span className="text-muted-foreground"> — {blocksText.toFill}</span>
      </p>
    );
  }
  return (
    <ol className="flex flex-col gap-2">
      {sections.map((section, index) => {
        const line = line_label ? section.line.trim() : '';
        const text = text_label ? section.text.trim() : '';
        return (
          <li
            // A section has no id: its place is its own while the block is shown.
            key={index}
            className="grid gap-x-6 gap-y-1 rounded-xl bg-sidebar px-3 py-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"
          >
            <div className="flex min-w-0 flex-col gap-1">
              <h4 className="font-extrabold">
                {sectionHeading(section, repeats) || blocksText.newSection}
              </h4>
              {line && (
                <p
                  className="font-mono font-bold break-words"
                  aria-label={`${line_label} : ${line}`}
                >
                  {line}
                </p>
              )}
            </div>
            {text && (
              <p className="text-[15px] whitespace-pre-line" aria-label={`${text_label} : ${text}`}>
                {text}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function StepsDisplay({
  block,
  onToggle,
}: {
  block: Of<'steps'>;
  onToggle?: (index: number, done: boolean) => void;
}) {
  const { durations } = block.config;
  const steps = block.data.steps;
  if (!steps.some((step) => step.text.trim() !== '')) return <Empty />;
  const total = totalMinutes(steps);
  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col gap-1">
        {steps.map((step, index) =>
          step.text.trim() === '' ? null : (
            <li key={index} className="flex items-start gap-3">
              <Checkbox
                className="mt-0.5 size-5"
                aria-label={blocksText.stepDone(index + 1)}
                checked={step.done}
                disabled={!onToggle}
                onChange={(event) => onToggle?.(index, event.target.checked)}
              />
              <span className="w-6 shrink-0 font-extrabold text-muted-foreground tabular-nums">
                {index + 1}.
              </span>
              <span
                className={cn(
                  'flex-1 text-[15px] whitespace-pre-line',
                  step.done && 'text-muted-foreground line-through',
                )}
              >
                {step.text.trim()}
              </span>
              {durations && step.minutes !== null && step.minutes > 0 && (
                <span className="shrink-0 text-sm font-bold text-muted-foreground tabular-nums">
                  {minutesText(step.minutes)}
                </span>
              )}
            </li>
          ),
        )}
      </ol>
      {durations && total > 0 && (
        <p className="self-end text-sm font-extrabold">{blocksText.total(minutesText(total))}</p>
      )}
    </div>
  );
}
