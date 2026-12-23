import { gridCellLabel, gridCellOn, toggleGridCell, type Block } from '@damdipedia/shared';
import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import { blocksText } from '@/texts/blocks';

type GridBlock = Extract<Block, { kind: 'grid' }>;

/**
 * The cells of a grid, a line by row, checked with a click when `onChange` is given. Groups (a
 * beat, a week) are set apart, each on a faint band; `playing` marks the column the
 * loop is on. Laid out with a CSS grid, not a table: the content's table styles stay out of it.
 */
export function GridCells({
  block,
  playing = null,
  onChange,
}: {
  block: GridBlock;
  playing?: number | null;
  onChange?: (block: Block) => void;
}) {
  const { rows, cells, group, count } = block.config;
  const indexes = Array.from({ length: cells }, (_, index) => index);
  const days = count === 'days';
  const cellName = (index: number) =>
    days ? gridCellLabel(block, index) : blocksText.cellNumber(index + 1);
  // A gap before each group but the first, each group on its band: a beat, a week.
  const gapBefore = (index: number) => index > 0 && index % group === 0;
  const style: CSSProperties = {
    gridTemplateColumns: `max-content repeat(${cells}, ${days ? '2.5rem' : '1.75rem'})`,
  };

  return (
    <div className="overflow-x-auto pb-1">
      <div className="inline-grid items-center gap-y-1.5" style={style}>
        <span />
        {indexes.map((index) => (
          <span
            key={index}
            aria-hidden="true"
            className={cn(
              'h-5 text-center text-xs leading-5 font-extrabold tabular-nums',
              days || index % group === 0 ? 'text-muted-foreground' : 'text-transparent',
              gapBefore(index) && 'ml-2',
              playing === index && 'text-primary',
            )}
          >
            {gridCellLabel(block, index) || '·'}
          </span>
        ))}

        {rows.map((row) => (
          <div key={row.id} role="group" aria-label={row.label} className="contents">
            <span className="pr-4 text-sm font-extrabold whitespace-nowrap">{row.label}</span>
            {indexes.map((index) => {
              const on = gridCellOn(block, row.id, index);
              return (
                <span
                  key={index}
                  className={cn(
                    'flex h-9 items-center justify-center',
                    gapBefore(index) && 'ml-2',
                    'bg-secondary/70',
                    index % group === 0 && 'rounded-l-lg',
                    (index + 1) % group === 0 || index === cells - 1 ? 'rounded-r-lg' : '',
                  )}
                >
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={blocksText.gridCell(row.label, cellName(index))}
                    disabled={!onChange}
                    onClick={() => onChange?.(toggleGridCell(block, row.id, index))}
                    className={cn(
                      'size-6 rounded-[7px] border-2 transition-colors disabled:cursor-default',
                      on ? 'border-primary bg-primary' : 'border-border-strong bg-background',
                      onChange && !on && 'hover:border-primary',
                      playing === index &&
                        'ring-2 ring-primary/60 ring-offset-1 ring-offset-background',
                    )}
                  />
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
