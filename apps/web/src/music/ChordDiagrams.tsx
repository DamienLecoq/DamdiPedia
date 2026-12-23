import { chordNames, type ChordInstrument } from '@damdipedia/shared';
import { musicText } from '@/texts/music';
import { ChordDiagram } from './ChordDiagram';

/** The diagrams of the chords of a text, each once, in order. */
export function ChordDiagrams({
  chords,
  instrument = 'guitar',
}: {
  chords: string;
  instrument?: ChordInstrument;
}) {
  const names = chordNames(chords);
  if (names.length === 0) return null;
  return (
    <ul
      aria-label={musicText.diagrams(names.length)}
      className="flex list-none flex-wrap gap-3 ps-0"
    >
      {names.map((name) => (
        <li key={name}>
          <ChordDiagram name={name} instrument={instrument} />
        </li>
      ))}
    </ul>
  );
}
