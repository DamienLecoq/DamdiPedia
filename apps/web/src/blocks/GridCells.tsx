import { gridCellLabel, gridCellOn, toggleGridCell, type Block } from '@damdipedia/shared';
import { cn } from '@/lib/utils';
import { blocksText } from '@/texts/blocks';

type GridBlock = Extract<Block, { kind: 'grid' }>;

/**
 * The cells of a grid, a line by row, checked with a click when `onChange` is given. Groups (a
 * beat, a week) are set apart; `playing` marks the cell the loop is on.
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
  const groupStart = (index: number) => index > 0 && index % group === 0;
  const cellName = (index: number) =>
    count === 'days' ? gridCellLabel(block, index) : blocksText.cellNumber(index + 1);

  return (
    <div className="overflow-x-auto pb-1">
      <table className="border-separate border-spacing-y-1">
        <thead>
          <tr>
            <td />
            {indexes.map((index) => (
              <th
                key={index}
                scope="col"
                className={cn(
                  'text-center text-xs font-bold text-muted-foreground tabular-nums',
                  groupStart(index) && 'pl-2',
                )}
              >
                {gridCellLabel(block, index)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row" className="pr-3 text-left text-sm font-extrabold whitespace-nowrap">
                {row.label}
              </th>
              {indexes.map((index) => {
                const on = gridCellOn(block, row.id, index);
                return (
                  <td key={index} className={groupStart(index) ? 'pl-2' : 'pl-0.5'}>
                    <button
                      type="button"
                      aria-pressed={on}
                      aria-label={blocksText.gridCell(row.label, cellName(index))}
                      disabled={!onChange}
                      onClick={() => onChange?.(toggleGridCell(block, row.id, index))}
                      className={cn(
                        'block size-7 rounded-md border-2 disabled:cursor-default',
                        on ? 'border-primary bg-primary' : 'border-border-strong bg-background',
                        onChange && !on && 'hover:bg-secondary',
                        playing === index &&
                          'ring-2 ring-ring ring-offset-1 ring-offset-background',
                      )}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
