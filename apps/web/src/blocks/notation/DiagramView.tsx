import mermaid from 'mermaid';
import { useEffect, useId, useState } from 'react';
import { Problem } from '@/components/common';
import { blocksText } from '@/texts/blocks';

let ready = false;

/** Mermaid once per page: dark, strict (no script nor link in a diagram). */
function setUp() {
  if (ready) return;
  mermaid.initialize({ startOnLoad: false, theme: 'dark', securityLevel: 'strict' });
  ready = true;
}

/** A diagram in Mermaid, drawn by Mermaid (loaded only with a diagram). */
export default function DiagramView({ text }: { text: string }) {
  const id = `diagram-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [drawn, setDrawn] = useState<{ text: string; svg: string | null } | null>(null);

  useEffect(() => {
    let live = true;
    setUp();
    mermaid
      .render(id, text)
      .then(({ svg }) => {
        if (live) setDrawn({ text, svg });
      })
      .catch(() => {
        if (live) setDrawn({ text, svg: null });
      });
    return () => {
      live = false;
    };
  }, [id, text]);

  if (!drawn) return <p className="text-sm text-muted-foreground">{blocksText.loading}</p>;
  if (drawn.svg === null) {
    return (
      <div className="flex flex-col gap-2">
        <Problem>{blocksText.diagramProblem}</Problem>
        <pre className="rounded-xl bg-secondary p-3 font-mono text-sm whitespace-pre-wrap">
          {drawn.text}
        </pre>
      </div>
    );
  }
  // Mermaid's strict mode cleans what it draws: no script, no link that runs code.
  return (
    <div
      className="overflow-x-auto [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full"
      dangerouslySetInnerHTML={{ __html: drawn.svg }}
    />
  );
}
