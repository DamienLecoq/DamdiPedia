import type { ChordInstrument } from '@damdipedia/shared';
import { musicText } from '@/texts/music';
import { chordShape } from './chords';
import { KeyboardDiagram } from './KeyboardDiagram';
import { ukuleleShape } from './ukulele';

const LEFT = 18;
const TOP = 16;
const GAP_X = 12;
const GAP_Y = 15;

/**
 * A chord diagram (spec 10.4): for a guitar or a ukulele, the strings upright, the lowest on the
 * left, the frets across, a dot where a finger goes, ✕ over a string not played and ○ over an open
 * one; for a keyboard, its keys. Drawn here, without a library: a few lines and circles.
 */
export function ChordDiagram({
  name,
  instrument = 'guitar',
}: {
  name: string;
  instrument?: ChordInstrument;
}) {
  if (instrument === 'keyboard') return <KeyboardDiagram name={name} />;
  const shape = instrument === 'ukulele' ? ukuleleShape(name) : chordShape(name);
  if (!shape) {
    return (
      <figure
        role="img"
        aria-label={musicText.unknownChord(name)}
        className="flex w-20 flex-col items-center gap-1"
      >
        <span className="flex h-[86px] w-[78px] items-center justify-center rounded-lg border-2 border-dashed border-border-strong text-xl font-extrabold text-muted-foreground">
          {musicText.unknown}
        </span>
        <figcaption className="text-sm font-extrabold">{name}</figcaption>
      </figure>
    );
  }
  const STRINGS = shape.frets.length;
  const WIDTH = LEFT + GAP_X * (STRINGS - 1) + 10;
  const played = shape.frets.filter((fret): fret is number => fret !== null);
  const rows = Math.max(4, ...played);
  const height = TOP + GAP_Y * rows + 6;
  const x = (string: number) => LEFT + GAP_X * string;
  const y = (fret: number) => TOP + GAP_Y * (fret - 0.5);

  return (
    <figure
      role="img"
      aria-label={musicText.diagram(name)}
      className="flex w-20 flex-col items-center gap-1"
    >
      <svg
        viewBox={`0 0 ${WIDTH} ${height}`}
        width={WIDTH}
        height={height}
        aria-hidden="true"
        className="text-foreground"
      >
        {shape.baseFret > 1 ? (
          <text x={2} y={y(1) + 4} fontSize="9" fill="currentColor" className="font-bold">
            {musicText.baseFret(shape.baseFret)}
          </text>
        ) : (
          <rect
            x={LEFT - 1}
            y={TOP - 3}
            width={GAP_X * (STRINGS - 1) + 2}
            height={3}
            fill="currentColor"
          />
        )}
        {Array.from({ length: rows + 1 }, (_, fret) => (
          <line
            key={`fret-${fret}`}
            x1={LEFT}
            x2={x(STRINGS - 1)}
            y1={TOP + GAP_Y * fret}
            y2={TOP + GAP_Y * fret}
            stroke="currentColor"
            strokeOpacity={0.45}
          />
        ))}
        {Array.from({ length: STRINGS }, (_, string) => (
          <line
            key={`string-${string}`}
            x1={x(string)}
            x2={x(string)}
            y1={TOP}
            y2={TOP + GAP_Y * rows}
            stroke="currentColor"
            strokeOpacity={0.6}
          />
        ))}
        {shape.barres.map((fret) => {
          const strings = shape.frets.flatMap((value, string) => (value === fret ? [string] : []));
          const first = Math.min(...strings);
          const last = Math.max(...strings);
          return (
            <rect
              key={`barre-${fret}`}
              x={x(first) - 4.5}
              y={y(fret) - 4.5}
              width={x(last) - x(first) + 9}
              height={9}
              rx={4.5}
              fill="var(--primary)"
            />
          );
        })}
        {shape.frets.map((fret, string) =>
          fret === null ? (
            <text
              key={`mark-${string}`}
              x={x(string)}
              y={TOP - 6}
              fontSize="9"
              textAnchor="middle"
              fill="currentColor"
            >
              ✕
            </text>
          ) : fret === 0 ? (
            <circle
              key={`mark-${string}`}
              cx={x(string)}
              cy={TOP - 9}
              r={3}
              fill="none"
              stroke="currentColor"
            />
          ) : shape.barres.includes(fret) ? null : (
            <circle
              key={`mark-${string}`}
              cx={x(string)}
              cy={y(fret)}
              r={4.5}
              fill="var(--primary)"
            />
          ),
        )}
      </svg>
      <figcaption className="text-sm font-extrabold">{name}</figcaption>
    </figure>
  );
}
