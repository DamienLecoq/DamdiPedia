import type { SaidLine } from '@damdipedia/shared';
import { shorten } from '../entry/ask';
import type { StoredSegment } from '../librarian/store';

/**
 * A moment of a transcript: some of its lines gathered in a passage, which the AI reads and cites.
 * What was made from a passage (an exercise, a thing to know) is then looked for among its lines
 * (lineAbout): it leads to the sentence itself, the passage may begin a minute before.
 */
export interface Moment extends SaidLine {
  lines: SaidLine[];
}

/** The segments of a transcript, gathered in moments of at most `limit` characters. */
export function momentsOf(segments: readonly StoredSegment[], limit: number): Moment[] {
  const moments: Moment[] = [];
  let current: Moment | null = null;
  for (const segment of segments) {
    const text = segment.text.trim();
    if (text === '') continue;
    const line = { start_s: segment.start_s, text };
    if (current && current.text.length + 1 + text.length <= limit) {
      current.text += ` ${text}`;
      current.lines.push(line);
    } else {
      current = { start_s: segment.start_s, text: shorten(text, limit), lines: [line] };
      moments.push(current);
    }
  }
  return moments;
}
