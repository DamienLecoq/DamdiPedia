import type { CoachPathResponse } from '@damdipedia/shared';
import type { SkillItem } from '@/data/repo';

/**
 * What the app keeps of a path the Coach proposed (spec 6.4): the last one of each skill, on this
 * device, so that it can be read again without asking the AI. And the order of the things to know
 * once a path is kept.
 */

export interface SavedPath {
  /** The day it was proposed, YYYY-MM-DD. */
  day: string;
  path: CoachPathResponse;
}

const pathKey = (skillId: string) => `damdipedia:coach-path:${skillId}`;

export function savedPath(skillId: string): SavedPath | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(pathKey(skillId)) ?? 'null');
    if (typeof value !== 'object' || value === null) return null;
    const { day, path } = value as Partial<SavedPath>;
    if (typeof day !== 'string' || typeof path !== 'object' || path === null) return null;
    if (!Array.isArray(path.steps) || typeof path.intro !== 'string') return null;
    return { day, path };
  } catch {
    return null;
  }
}

export function savePath(skillId: string, saved: SavedPath): void {
  try {
    localStorage.setItem(pathKey(skillId), JSON.stringify(saved));
  } catch {
    // Storage blocked: the path lasts until the dialog closes.
  }
}

/**
 * The things to know once a path is kept: those checked first, as they were; then those the path
 * goes through, in its order; then the others not checked, as they were.
 */
export function orderAfterPath(items: SkillItem[], pathIds: readonly string[]): string[] {
  const open = new Set(items.filter((item) => !item.done).map((item) => item.id));
  const inPath: string[] = [];
  for (const id of pathIds) if (open.has(id) && !inPath.includes(id)) inPath.push(id);
  const placed = new Set(inPath);
  return [
    ...items.filter((item) => item.done).map((item) => item.id),
    ...inPath,
    ...items.filter((item) => !item.done && !placed.has(item.id)).map((item) => item.id),
  ];
}
