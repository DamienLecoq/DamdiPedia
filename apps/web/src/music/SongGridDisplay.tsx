import { chordNames, type SongSection } from '@damdipedia/shared';
import { musicText } from '@/texts/music';
import { ChordDiagrams } from './ChordDiagrams';

/**
 * A song grid as it reads (spec 10.4): the diagrams of its chords, then each section with its
 * chords and, beside them, its lyrics. On a narrow screen, the lyrics go under, folded.
 */
export function SongGridDisplay({ sections }: { sections: SongSection[] }) {
  const chords = sections.map((section) => section.chords).join(' ');
  return (
    <div className="flex flex-col gap-4">
      <ChordDiagrams chords={chords} />
      <ol className="flex flex-col gap-3">
        {sections.map((section, index) => {
          const names = section.chords.split(/\s+/).filter((part) => part !== '');
          const lyrics = section.lyrics.trim();
          return (
            <li
              // A section has no id: its place is its own while the grid is shown.
              key={index}
              className="grid gap-x-6 gap-y-2 rounded-xl border-2 border-border bg-sidebar p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"
            >
              <div className="flex min-w-0 flex-col gap-2">
                <h4 className="text-base font-extrabold">
                  {section.name.trim() || musicText.newSection}
                  {section.repeat > 1 && ' '}
                  {section.repeat > 1 && (
                    <span className="ml-1 text-muted-foreground">
                      {musicText.times(section.repeat)}
                    </span>
                  )}
                </h4>
                {names.length > 0 && (
                  <p className="flex flex-wrap gap-1.5">
                    {names.map((name, at) => (
                      <span
                        key={at}
                        className={
                          chordNames(name).length > 0
                            ? 'rounded-lg bg-secondary px-2 py-0.5 font-mono font-bold'
                            : 'px-1 py-0.5 font-mono text-muted-foreground'
                        }
                      >
                        {name}
                      </span>
                    ))}
                  </p>
                )}
              </div>
              {lyrics && (
                <>
                  <p className="hidden text-[15px] whitespace-pre-line md:block">{lyrics}</p>
                  <details className="md:hidden">
                    <summary className="cursor-pointer text-sm font-bold text-muted-foreground">
                      {musicText.lyrics}
                    </summary>
                    <p className="mt-1 text-[15px] whitespace-pre-line">{lyrics}</p>
                  </details>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
