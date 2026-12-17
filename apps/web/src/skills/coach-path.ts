import type { CoachPathResponse, DocNode } from '@damdipedia/shared';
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

function paragraph(content: DocNode[]): DocNode {
  return { type: 'paragraph', content };
}

/**
 * A path as notes of the skill: a heading with its day and its mode, the introduction, then the
 * steps as a numbered list, the title of each in bold and its advice after it. A step from general
 * knowledge keeps its label (spec 8.3).
 */
export function pathToBlocks(saved: SavedPath, day: string, label: string): DocNode[] {
  const blocks: DocNode[] = [
    {
      type: 'heading',
      attrs: { level: 3 },
      content: [{ type: 'text', text: `Parcours du Coach, ${day}` }],
    },
  ];
  if (saved.path.intro.trim() !== '') {
    blocks.push(paragraph([{ type: 'text', text: saved.path.intro.trim() }]));
  }
  blocks.push({
    type: 'orderedList',
    attrs: { start: 1 },
    content: saved.path.steps.map((step) => {
      const parts: DocNode[] = [
        { type: 'text', text: step.label, marks: [{ type: 'bold' }] } as DocNode,
      ];
      const rest = [step.advice.trim(), step.general ? `(${label})` : ''].filter(
        (text) => text !== '',
      );
      if (rest.length > 0) parts.push({ type: 'text', text: ` — ${rest.join(' ')}` });
      return { type: 'listItem', content: [paragraph(parts)] };
    }),
  });
  return blocks;
}

/** The notes of an entry with blocks added at their end. */
export function appendBlocks(content: unknown, blocks: DocNode[]): DocNode {
  const doc =
    typeof content === 'object' && content !== null && (content as DocNode).type === 'doc'
      ? (content as DocNode)
      : { type: 'doc', content: [] };
  // An empty document holds one empty paragraph: it gives way.
  const kept = (doc.content ?? []).filter(
    (node, _index, all) =>
      !(all.length === 1 && node.type === 'paragraph' && (node.content ?? []).length === 0),
  );
  return { ...doc, type: 'doc', content: [...kept, ...blocks] };
}
