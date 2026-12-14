import { MARK_END, MARK_START } from '@/data/repo';

/** An excerpt with the words found highlighted, its spaces and line breaks folded. */
export function Highlighted({ text }: { text: string }) {
  const [before = '', ...pieces] = text.replace(/\s+/g, ' ').trim().split(MARK_START);
  return (
    <>
      {before}
      {pieces.map((piece, index) => {
        const [found = '', after = ''] = piece.split(MARK_END);
        return (
          // The pieces never move: their place is their key.
          <span key={index}>
            <mark className="rounded bg-primary/25 px-0.5 text-foreground">{found}</mark>
            {after}
          </span>
        );
      })}
    </>
  );
}
