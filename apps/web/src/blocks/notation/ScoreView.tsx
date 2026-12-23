import abcjs from 'abcjs';
import { useEffect, useRef } from 'react';

/** A score in ABC notation, drawn by abcjs (loaded only with a score). */
export default function ScoreView({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    abcjs.renderAbc(ref.current, text, {
      responsive: 'resize',
      foregroundColor: 'currentColor',
      paddingleft: 0,
      paddingright: 0,
    });
  }, [text]);
  return <div ref={ref} className="notation-score text-foreground" />;
}
