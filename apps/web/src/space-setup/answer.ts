import { normalizeWords } from '@damdipedia/shared';

/**
 * An example chip added to the answer being written: after a comma, its capital dropped unless it
 * starts an acronym (« PC » stays). An example already in the answer is not added twice.
 */
export function withExample(answer: string, example: string): string {
  const text = answer.trimEnd();
  if (!text) return example;
  if (normalizeWords(text).includes(normalizeWords(example))) return answer;
  if (/[.!?…]$/.test(text)) return `${text} ${example}`;
  const word = /^\p{Lu}\p{Ll}/u.test(example)
    ? example.charAt(0).toLocaleLowerCase('fr-FR') + example.slice(1)
    : example;
  return `${text}, ${word}`;
}
