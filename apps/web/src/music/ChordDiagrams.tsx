import { chordNames } from '@damdipedia/shared';
import { musicText } from '@/texts/music';
import { ChordDiagram } from './ChordDiagram';

/** The diagrams of the chords of a text, each once, in order. */
export function ChordDiagrams({ chords }: { chords: string }) {
  const names = chordNames(chords);
  if (names.length === 0) return null;
  return (
    <ul aria-label={musicText.diagrams(names.length)} className="flex flex-wrap gap-3">
      {names.map((name) => (
        <li key={name}>
          <ChordDiagram name={name} />
        </li>
      ))}
    </ul>
  );
}
