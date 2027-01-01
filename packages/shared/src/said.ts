/**
 * What is said in a recording, and where: the line of a transcript that says something, and where
 * the lines of a transcript are in another one of the same recording.
 */

/** A line of a transcript: when it begins, in seconds, and what is said. */
export interface SaidLine {
  start_s: number;
  text: string;
}

/** A text to look for among the lines, and how much its words count. */
export interface Clue {
  text: string;
  weight: number;
}

/** What is looked for is often spread over the lines of a few seconds: how far a line looks ahead. */
const AHEAD_S = 15;

const SIGNS = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}';
/** A kana or a kanji is a word of its own: these scripts have no spaces. */
const WORDS = new RegExp(`[${SIGNS}]|(?:(?![${SIGNS}])[\\p{L}\\p{N}])+`, 'gu');

/** The words of a text, each once: without case nor accents, but か and が stay two signs. */
function wordsOf(text: string): Set<string> {
  const plain = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase();
  return new Set(plain.match(WORDS) ?? []);
}

/** The words of a line, read once: many texts are looked for among the same lines. */
const WORDS_OF_LINES = new WeakMap<SaidLine, Set<string>>();

function wordsOfLine(line: SaidLine): Set<string> {
  let words = WORDS_OF_LINES.get(line);
  if (!words) {
    words = wordsOf(line.text);
    WORDS_OF_LINES.set(line, words);
  }
  return words;
}

/**
 * How well each line begins what the clues say: their words heard from that line on, within a few
 * seconds. A word counts the more as fewer lines hold it (« est » says nothing of where), and the
 * less as it comes later after the line. `whole`: what a line saying them all at once would get.
 */
function scoresOf(
  lines: readonly SaidLine[],
  clues: readonly Clue[],
): { scores: number[]; whole: number } {
  const values = new Map<string, number>();
  for (const { text, weight } of clues) {
    for (const word of wordsOf(text)) {
      const holding = lines.filter((line) => wordsOfLine(line).has(word)).length;
      const value = weight / Math.sqrt(Math.max(holding, 1));
      values.set(word, Math.max(values.get(word) ?? 0, value));
    }
  }
  const scores = lines.map((line, index) => {
    const heard = new Set<string>();
    let score = 0;
    for (let next = index; next < lines.length; next += 1) {
      const later = lines[next] ?? line;
      const wait = later.start_s - line.start_s;
      if (next > index && wait >= AHEAD_S) break;
      for (const word of wordsOfLine(later)) {
        if (heard.has(word)) continue;
        heard.add(word);
        score += (values.get(word) ?? 0) * (1 - wait / AHEAD_S);
      }
    }
    return score;
  });
  return { scores, whole: [...values.values()].reduce((sum, value) => sum + value, 0) };
}

/**
 * The line where something is said: the one most of its words are in, or follow within a few
 * seconds; the first of them, should it be said twice. Nothing in common: the first line.
 *
 * Measured on 134 exercises and things to know the real AI wrote on four lessons (2027-01-01):
 * 94 % lead to the right line; the beginning of the passage the AI had read did 31 % of the time,
 * 23 s too early on average.
 */
export function lineAbout(lines: readonly SaidLine[], clues: readonly Clue[]): SaidLine | null {
  let best = lines[0] ?? null;
  let bestScore = 0;
  scoresOf(lines, clues).scores.forEach((score, index) => {
    if (score <= bestScore + 1e-9) return;
    best = lines[index] ?? null;
    bestScore = score;
  });
  return best;
}

/**
 * The line a moment falls in: the last one that begins at or before it (-1: none does). A link
 * and a thing to know keep whole seconds: the line that begins within that second is the one.
 */
export function lineAt(lines: readonly { start_s: number }[], at: number): number {
  return lines.findLastIndex(({ start_s }) => Math.floor(start_s) <= at);
}

/** What was at `from_s` in a transcript is at `to_s` in the one made again. */
export interface SaidMove {
  from_s: number;
  to_s: number;
}

/** How late, or early, a transcript can be on another: they are compared that far. */
const LATE_S = 150;
const EARLY_S = 40;
/** A line that finds less of its words again is not taken for the same. */
const SAME_SHARE = 0.25;

/**
 * Where each line of a transcript is said in another one of the same recording, made again: nearly
 * the same words in the same order, but cut and timed otherwise. The lines are placed together, in
 * their order, where the most of their words are heard. One that is not found again moves as much
 * as the one before it.
 *
 * Measured on 4,153 lines of real transcripts, against YouTube's own times (2027-01-01): 96 % lead
 * to the right line, 99.9 % to it or to the one beside; left at their time, 76 % did.
 */
export function followLines(before: readonly SaidLine[], after: readonly SaidLine[]): SaidMove[] {
  // best[j]: the most the lines so far can find again, the last of them being said by line j.
  let best = new Float64Array(after.length);
  const steps = before.map((line) => {
    const from = after.findIndex((other) => other.start_s >= line.start_s - LATE_S);
    const near = after.filter(
      (other) => other.start_s >= line.start_s - LATE_S && other.start_s <= line.start_s + EARLY_S,
    );
    const { scores, whole } = scoresOf(near, [{ text: line.text, weight: 1 }]);
    const places = new Uint32Array(after.length);
    const next = new Float64Array(after.length);
    for (let index = 0; index < after.length; index += 1) {
      const here = (best[index] ?? 0) + (scores[index - from] ?? 0);
      const earlier = index > 0 ? (next[index - 1] ?? 0) : -1;
      places[index] = earlier >= here ? (places[index - 1] ?? 0) : index;
      next[index] = Math.max(earlier, here);
    }
    best = next;
    return { from, scores, whole, places };
  });

  // Back from the last line: each one is where the best way went through.
  let place = after.length - 1;
  const found = before.map((): number | null => null);
  for (let index = before.length - 1; index >= 0; index -= 1) {
    const step = steps[index];
    if (!step || place < 0) break;
    place = step.places[place] ?? place;
    const score = step.scores[place - step.from] ?? 0;
    if (score > 0 && score >= step.whole * SAME_SHARE) found[index] = after[place]?.start_s ?? null;
  }

  const firstFound = found.findIndex((at) => at !== null);
  let shift = firstFound < 0 ? 0 : (found[firstFound] ?? 0) - (before[firstFound]?.start_s ?? 0);
  return before.map(({ start_s }, index) => {
    const at = found[index];
    if (at !== null && at !== undefined) shift = at - start_s;
    return { from_s: start_s, to_s: Math.max(0, start_s + shift) };
  });
}

/** Where a moment goes: with the line it falls in (see lineAt). */
export function moveMoment(moves: readonly SaidMove[], at: number): number {
  return moves.findLast(({ from_s }) => Math.floor(from_s) <= at)?.to_s ?? at;
}
