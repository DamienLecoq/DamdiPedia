import { normalizeWords } from '@damdipedia/shared';
import type { GoalSummary } from '@/data/repo';

/** Words that say nothing of what a space is about. */
const COMMON = new Set(
  'a au aux avec dans de des du en et la le les ma mes mon ou par pour sa ses son sur ta tes ton un une the of and to in my'.split(
    ' ',
  ),
);

/** The words that count in a text, without accents nor capitals: « Guitare électrique », « C++ ». */
function wordsOf(text: string): string[] {
  return normalizeWords(text)
    .split(/[^\p{L}\p{N}+#]+/u)
    .filter((word) => word.length > 1 && !COMMON.has(word));
}

/** « échecs » is in « jouer aux échecs », « jeux » in « finir un jeu »; « go » only is « go ». */
function saysWord(title: readonly string[], word: string): boolean {
  if (word.length < 3) return title.includes(word);
  const stem = word.length > 3 ? word.replace(/[sx]$/, '') : word;
  return title.some((candidate) => candidate.startsWith(stem));
}

/**
 * The open goals a new space named `name` may take in (spec 6.2): those that say every word of its
 * name, wherever they are, then the others that are in no space. The one it is made for
 * (`madeForId`) comes first, whatever it says and wherever it stands; one ticked by hand
 * (`chosen`) stays, whatever the name becomes.
 */
export function goalsForSpace(
  goals: readonly GoalSummary[],
  name: string,
  madeForId?: string,
  chosen?: ReadonlyMap<string, boolean>,
): { about: GoalSummary[]; others: GoalSummary[] } {
  const words = wordsOf(name);
  const about = goals.filter((goal) => goal.id === madeForId);
  const others: GoalSummary[] = [];
  for (const goal of goals) {
    if (goal.status !== 'open' || goal.id === madeForId) continue;
    const title = wordsOf(goal.title);
    if (words.length > 0 && words.every((word) => saysWord(title, word))) about.push(goal);
    else if (goal.space_ids.length === 0 || chosen?.get(goal.id)) others.push(goal);
  }
  return { about, others };
}
