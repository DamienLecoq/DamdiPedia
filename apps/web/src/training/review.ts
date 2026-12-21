import { TRAINING_COUNTS } from '@damdipedia/shared';
import type { SkillItem, Training } from '@/data/repo';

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
 * What the review proposes to keep: a proof for each skill aimed at, and each thing to know not
 * checked yet whose exercises were all right.
 */
export function reviewLines(
  training: Training,
  skills: ReadonlyArray<{ id: string; title: string }>,
  openItems: ReadonlyArray<Pick<SkillItem, 'id' | 'label' | 'done'>>,
): ReviewLine[] {
  const aimed = new Set(training.target_ids);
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

/** The lengths offered: the usual ones below what the things to know can give, then that. */
export function countChoices(available: number): number[] {
  const most = Math.min(available, Math.max(...TRAINING_COUNTS));
  return [...new Set([...TRAINING_COUNTS.filter((count) => count < most), most])].filter(
    (count) => count > 0,
  );
}
