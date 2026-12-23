import { musicText } from '@/texts/music';
import { chordNotes } from './theory';

/** Whether a pitch class is a black key. */
const BLACK = new Set([1, 3, 6, 8, 10]);
const WHITE_W = 13;
const WHITE_H = 52;
const BLACK_W = 8;
const BLACK_H = 32;

/**
 * A chord on a keyboard (spec 10.4): its notes pressed in root position, the bass below when it
 * has one, on two octaves or more. Drawn here, without a library.
 */
export function KeyboardDiagram({ name }: { name: string }) {
  const notes = chordNotes(name);
  if (!notes) {
    return (
      <figure
        role="img"
        aria-label={musicText.unknownChord(name)}
        className="flex flex-col items-center gap-1"
      >
        <span className="flex h-[56px] w-[120px] items-center justify-center rounded-lg border-2 border-dashed border-border-strong text-xl font-extrabold text-muted-foreground">
          {musicText.unknown}
        </span>
        <figcaption className="text-sm font-extrabold">{name}</figcaption>
      </figure>
    );
  }

  // Absolute notes from the C of the first octave: the bass first, the chord just above it.
  const bass = notes.bass;
  const root = bass !== null && notes.root < bass ? notes.root + 12 : notes.root;
  const pressed = new Set(notes.intervals.map((interval) => root + interval));
  if (bass !== null) pressed.add(bass);
  const keys = Math.max(24, Math.ceil((Math.max(...pressed) + 1) / 12) * 12);
  const whites = Array.from({ length: keys }, (_, note) => note).filter(
    (note) => !BLACK.has(note % 12),
  );
  const whiteX = (note: number) => whites.indexOf(note) * WHITE_W;
  const width = whites.length * WHITE_W + 1;

  return (
    <figure
      role="img"
      aria-label={musicText.diagram(name)}
      className="flex flex-col items-center gap-1"
    >
      <svg
        viewBox={`0 0 ${width} ${WHITE_H + 1}`}
        width={width}
        height={WHITE_H + 1}
        aria-hidden="true"
        className="text-foreground"
      >
        {whites.map((note) => (
          <rect
            key={note}
            x={whiteX(note) + 0.5}
            y={0.5}
            width={WHITE_W}
            height={WHITE_H}
            rx={2}
            fill={pressed.has(note) ? 'var(--primary)' : 'var(--foreground)'}
            fillOpacity={pressed.has(note) ? 1 : 0.9}
            stroke="var(--background)"
          />
        ))}
        {Array.from({ length: keys }, (_, note) => note)
          .filter((note) => BLACK.has(note % 12))
          .map((note) => (
            <rect
              key={note}
              x={whiteX(note + 1) - BLACK_W / 2 + 0.5}
              y={0.5}
              width={BLACK_W}
              height={BLACK_H}
              rx={1.5}
              fill={pressed.has(note) ? 'var(--primary)' : 'var(--background)'}
              stroke="var(--background)"
            />
          ))}
      </svg>
      <figcaption className="text-sm font-extrabold">{name}</figcaption>
    </figure>
  );
}
