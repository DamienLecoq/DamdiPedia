import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Problem } from '@/components/common';
import { blocksText } from '@/texts/blocks';

/** The formula drawn by KaTeX, or null when it does not read. */
function rendered(formula: string): string | null {
  try {
    return katex.renderToString(formula, { displayMode: true, throwOnError: true });
  } catch {
    return null;
  }
}

/**
 * Formulas in LaTeX, drawn by KaTeX (loaded only with a formula): one per paragraph. A formula
 * that does not read is shown as typed, with a word on why.
 */
export default function FormulaView({ text }: { text: string }) {
  const parts = text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  return (
    <div className="flex flex-col gap-2 overflow-x-auto">
      {parts.map((part, index) => {
        const html = rendered(part);
        return html === null ? (
          <div key={index} className="flex flex-col gap-2">
            <Problem>{blocksText.formulaProblem}</Problem>
            <pre className="rounded-xl bg-secondary p-3 font-mono text-sm whitespace-pre-wrap">
              {part}
            </pre>
          </div>
        ) : (
          // KaTeX writes its own markup from the formula, commands that run code left out.
          <div key={index} dangerouslySetInnerHTML={{ __html: html }} />
        );
      })}
    </div>
  );
}
