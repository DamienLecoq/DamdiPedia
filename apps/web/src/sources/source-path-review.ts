import type { PathResource, PathSkill, SourcePath } from '@damdipedia/shared';
import { common } from '@/texts/common';
import { sourcePathText } from '@/texts/source-path';

/** A thing to know proposed: kept by default, its words can change. */
export interface PathItemLine {
  key: string;
  label: string;
  kept: boolean;
  resource: PathResource | null;
  general: boolean;
}

/** A skill proposed, new or already in the space (existingId): kept by default. */
export interface PathSkillLine {
  key: string;
  existingId: string | null;
  title: string;
  partOf: string | null;
  after: string[];
  items: PathItemLine[];
  kept: boolean;
}

/** The skills proposed, each chapter followed by its skills, in the order of the source. */
export function reviewOfPath(path: SourcePath): PathSkillLine[] {
  const lines = path.skills.map((skill): PathSkillLine => ({
    key: skill.id,
    existingId: skill.existing_id,
    title: skill.title,
    partOf: skill.part_of,
    after: skill.after,
    kept: true,
    items: skill.items.map((item, index) => ({
      key: `${skill.id}-${index}`,
      label: item.label,
      kept: true,
      resource: item.resource,
      general: item.general,
    })),
  }));
  const keys = new Set(lines.map((line) => line.key));
  const ordered: PathSkillLine[] = [];
  const visit = (line: PathSkillLine) => {
    if (ordered.includes(line)) return;
    ordered.push(line);
    for (const child of lines) if (child.partOf === line.key) visit(child);
  };
  for (const line of lines) if (line.partOf === null || !keys.has(line.partOf)) visit(line);
  for (const line of lines) visit(line);
  return ordered;
}

/** A skill inside a chapter of the path: shown under it. */
export function isPart(lines: readonly PathSkillLine[], line: PathSkillLine): boolean {
  return line.partOf !== null && lines.some((other) => other.key === line.partOf);
}

export function keptItems(line: PathSkillLine): PathItemLine[] {
  return line.items.filter((item) => item.kept && item.label.trim() !== '');
}

export function keptSkills(lines: readonly PathSkillLine[]): PathSkillLine[] {
  return lines.filter((line) => line.kept);
}

/** A new skill kept needs a name; one already there keeps its own. */
export function pathSkillProblem(line: PathSkillLine): string | undefined {
  return line.kept && line.existingId === null && line.title.trim() === ''
    ? sourcePathText.skillTitleMissing
    : undefined;
}

export function pathHasProblems(lines: readonly PathSkillLine[]): boolean {
  return lines.some((line) => pathSkillProblem(line) !== undefined);
}

/** « Dans « Kana » · Après « Hiragana » · 3 choses à savoir »: links to skills left out go. */
export function pathSkillSummary(lines: readonly PathSkillLine[], line: PathSkillLine): string {
  const kept = new Map(
    keptSkills(lines).map((other) => [other.key, other.title.trim() || common.untitled]),
  );
  const parts: string[] = [];
  const children = keptSkills(lines).filter((other) => other.partOf === line.key).length;
  if (children > 0) parts.push(sourcePathText.chapter(children));
  const parent = line.partOf ? kept.get(line.partOf) : undefined;
  if (parent) parts.push(sourcePathText.partOf(parent));
  const before = line.after.flatMap((key) => {
    const title = kept.get(key);
    return title === undefined ? [] : [title];
  });
  if (before.length > 0) parts.push(sourcePathText.after(before));
  const items = keptItems(line).length;
  if (items > 0 || children === 0) parts.push(sourcePathText.itemCount(items));
  return parts.join(' · ');
}

/** What the base creates: the skills kept, their things to know kept, links between kept skills. */
export function pathToApply(lines: readonly PathSkillLine[]): PathSkill[] {
  const kept = keptSkills(lines);
  const keys = new Set(kept.map((line) => line.key));
  return kept.map((line) => ({
    id: line.key,
    existing_id: line.existingId,
    title: line.title.trim(),
    part_of: line.partOf !== null && keys.has(line.partOf) ? line.partOf : null,
    after: line.after.filter((key) => keys.has(key)),
    items: keptItems(line).map((item) => ({
      label: item.label.trim(),
      resource: item.resource,
      general: item.general,
    })),
  }));
}
