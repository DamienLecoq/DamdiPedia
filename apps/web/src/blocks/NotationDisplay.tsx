import { chordNames, type Block } from '@damdipedia/shared';
import { lazy, Suspense } from 'react';
import { ChordDiagrams } from '@/music/ChordDiagrams';
import { blocksText } from '@/texts/blocks';

type NotationBlock = Extract<Block, { kind: 'notation' }>;

// The heavy readers load only when a block needs them (spec 10.4).
const ScoreView = lazy(() => import('./notation/ScoreView'));
const FormulaView = lazy(() => import('./notation/FormulaView'));
const DiagramView = lazy(() => import('./notation/DiagramView'));

/** A notation as it reads: its text shown in its format. */
export function NotationDisplay({ block }: { block: NotationBlock }) {
  const { text } = block.data;
  if (!text.trim()) return <p className="text-sm text-muted-foreground">{blocksText.empty}</p>;
  const loading = <p className="text-sm text-muted-foreground">{blocksText.loading}</p>;

  switch (block.config.format) {
    case 'monospace':
      return (
        <pre className="overflow-x-auto rounded-xl bg-secondary p-3 font-mono text-sm leading-snug">
          {text.replace(/\s+$/, '')}
        </pre>
      );
    case 'chords': {
      const names = chordNames(text);
      return (
        <div className="flex flex-col gap-2">
          <p className="font-mono text-[15px] font-bold whitespace-pre-wrap">{text.trim()}</p>
          {names.length > 0 && (
            <details className="rounded-xl border-2 border-border p-3">
              <summary className="cursor-pointer text-sm font-extrabold">
                {blocksText.showDiagrams(blocksText.instruments[block.config.instrument])}
              </summary>
              <div className="mt-3">
                <ChordDiagrams chords={text} instrument={block.config.instrument} />
              </div>
            </details>
          )}
        </div>
      );
    }
    case 'score':
      return (
        <Suspense fallback={loading}>
          <ScoreView text={text} />
        </Suspense>
      );
    case 'formula':
      return (
        <Suspense fallback={loading}>
          <FormulaView text={text} />
        </Suspense>
      );
    case 'diagram':
      return (
        <Suspense fallback={loading}>
          <DiagramView text={text} />
        </Suspense>
      );
  }
}
