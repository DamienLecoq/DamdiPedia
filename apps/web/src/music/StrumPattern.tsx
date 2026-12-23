import { STROKE_SYMBOLS, strumBeats } from '@damdipedia/shared';
import { musicText } from '@/texts/music';

/** A strum pattern in big arrows, beat by beat; screen readers hear the strokes by name. */
export function StrumPattern({ pattern }: { pattern: string }) {
  const beats = strumBeats(pattern);
  if (!beats) return null;
  const spoken = beats
    .map((beat) => beat.map((stroke) => musicText.strokes[stroke].toLowerCase()).join(', '))
    .join(' ; ');
  return (
    <p role="img" aria-label={musicText.pattern(spoken)} className="flex flex-wrap gap-2">
      {beats.map((beat, index) => (
        <span
          // A pattern has no ids: the place of a beat is its own.
          key={index}
          aria-hidden="true"
          className="flex min-w-11 justify-center gap-1 rounded-lg border-2 border-border bg-secondary px-2 py-1 text-xl font-extrabold"
        >
          {beat.map((stroke, at) => (
            <span
              key={at}
              className={stroke === 'rest' || stroke === 'muted' ? 'text-muted-foreground' : ''}
            >
              {STROKE_SYMBOLS[stroke]}
            </span>
          ))}
        </span>
      ))}
    </p>
  );
}
