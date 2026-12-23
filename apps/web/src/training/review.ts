import {
  READY_TRAINING_KINDS,
  TRAINING_COUNTS,
  type ExerciseKind,
  type ReadyTrainingKind,
} from '@damdipedia/shared';
import type { SkillItem, Training, TrainingItem } from '@/data/repo';
import { trainingText } from '@/texts/training';

/** A line of the review, checked by default (spec 6.6, point 6). */
export interface ReviewLine {
  /** Unique on the screen. */
  key: string;
  kind: 'evidence' | 'check_item';
  /** The skill, or the thing to know. */
  id: string;
  label: string;
}

/**
 * What the review proposes to keep: a proof for each skill aimed at, or worked through one of its
 * things to know, and each thing to know not checked yet whose exercises were all right (a
 * challenge or a card said « Réussi » counts as right).
 */
export function reviewLines(
  training: Training,
  skills: ReadonlyArray<{ id: string; title: string }>,
  openItems: ReadonlyArray<Pick<SkillItem, 'id' | 'label' | 'done'> & { skill_id?: string }>,
): ReviewLine[] {
  const worked = new Set(training.items.flatMap((item) => item.targets));
  const aimed = new Set([
    ...training.target_ids,
    ...openItems.flatMap((item) => (item.skill_id && worked.has(item.id) ? [item.skill_id] : [])),
  ]);
  const lines: ReviewLine[] = skills
    .filter((skill) => aimed.has(skill.id))
    .map((skill) => ({
      key: `evidence:${skill.id}`,
      kind: 'evidence',
      id: skill.id,
      label: skill.title,
    }));

  const results = new Map<string, boolean>();
  for (const item of training.items) {
    for (const target of item.targets) {
      results.set(target, (results.get(target) ?? true) && item.result === 'correct');
    }
  }
  for (const item of openItems) {
    if (!item.done && results.get(item.id) === true) {
      lines.push({ key: `item:${item.id}`, kind: 'check_item', id: item.id, label: item.label });
    }
  }
  return lines;
}

/**
 * Minutes spent on a training, from its start: unknown when it was taken up again much later,
 * at least 1.
 */
export function trainingMinutes(startedAt: string, now: number = Date.now()): number | null {
  const minutes = Math.ceil((now - Date.parse(startedAt)) / 60_000);
  if (!Number.isFinite(minutes) || minutes > 180) return null;
  return Math.max(1, minutes);
}

/**
 * The formats offered when starting a training (spec 6.6): those the space prefers first, among
 * those the app can make now, then the others; the reading of kana only when there are kana.
 */
export function offeredFormats(preferred: readonly string[], kana: boolean): ReadyTrainingKind[] {
  const ready = READY_TRAINING_KINDS.filter((kind) => kind !== 'recognition' || kana);
  const first = preferred.flatMap((format) =>
    ready.find((kind) => kind === format) ? [format as ReadyTrainingKind] : [],
  );
  return [...new Set([...first, ...ready])];
}

/** The lengths offered: the usual ones below what the things to know can give, then that. */
export function countChoices(available: number): number[] {
  const most = Math.min(available, Math.max(...TRAINING_COUNTS));
  return [...new Set([...TRAINING_COUNTS.filter((count) => count < most), most])].filter(
    (count) => count > 0,
  );
}

/** The right answer of an exercise, in words: the reading, the right choice, the back. */
export function expectedText(item: TrainingItem): string {
  if (item.kind === 'mcq') return item.prompt.choices?.[item.expected.choice ?? -1] ?? '';
  if (item.kind === 'recognition') return item.expected.answers?.[0] ?? '';
  return item.expected.answer ?? '';
}

/** The exercises the person assesses: a result there reads « Réussi », not « Juste ». */
export function isSelfAssessed(item: TrainingItem): boolean {
  return item.kind === 'flashcard' || item.kind === 'practical';
}

/** The answers waiting for the AI: answered, not corrected yet. */
export function waitingAnswers(training: Training): TrainingItem[] {
  return training.items.filter((item) => item.result === null && item.answer !== null);
}

/** The answer expected, or the one the AI proposed when the document of exercises has no key. */
export function expectedLabel(item: TrainingItem): string {
  return item.expected.answer_source === 'ai'
    ? trainingText.expectedByAi
    : trainingText.expectedLabel;
}

/** The kind most exercises have: the format of a training taken from a document. */
export function dominantKind(items: ReadonlyArray<{ kind: ExerciseKind }>): ExerciseKind {
  const counts = new Map<ExerciseKind, number>();
  for (const item of items) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
  let best: ExerciseKind = items[0]?.kind ?? 'open';
  for (const [kind, count] of counts) if (count > (counts.get(best) ?? 0)) best = kind;
  return best;
}

/** A page typed, within the document: null when there is none. */
export function pageNumber(text: string, max: number): number | null {
  const page = Number.parseInt(text, 10);
  if (!Number.isFinite(page)) return null;
  return Math.min(Math.max(page, 1), max);
}
