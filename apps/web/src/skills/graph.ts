import type { SkillLink, SkillSummary } from '@/data/repo';

/**
 * The skills of a space as a path or a tree (spec 6.4), from their links:
 * - A prerequisite_of B: A comes before B;
 * - A part_of B: A sits under B, which heads a unit of the path.
 * Computed on screen: the links already refuse loops of one kind.
 */

/**
 * A step of the path: `index` counts the units from 1, the skills from 0. `unit` is the unit the
 * step is in (the unit itself for its head), null outside any unit.
 */
export interface PathStep {
  kind: 'unit' | 'skill';
  skill: SkillSummary;
  index: number;
  unit: string | null;
}

/** The path cut into its units, and the skills between them. */
export interface PathSection {
  /** The head of the unit, null for skills outside any unit. */
  unit: PathStep | null;
  steps: PathStep[];
}

/** Kahn's algorithm, ties broken by the order given: what is left (a loop) comes last. */
function topological(ids: string[], edges: [string, string][]): string[] {
  const rank = new Map(ids.map((id, index) => [id, index]));
  const incoming = new Map(ids.map((id) => [id, 0]));
  const next = new Map<string, string[]>();
  for (const [from, to] of edges) {
    if (from === to || !rank.has(from) || !rank.has(to)) continue;
    next.set(from, [...(next.get(from) ?? []), to]);
    incoming.set(to, (incoming.get(to) ?? 0) + 1);
  }
  const ready = ids.filter((id) => incoming.get(id) === 0);
  const order: string[] = [];
  while (ready.length > 0) {
    ready.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
    const id = ready.shift() as string;
    order.push(id);
    for (const to of next.get(id) ?? []) {
      const left = (incoming.get(to) ?? 0) - 1;
      incoming.set(to, left);
      if (left === 0) ready.push(to);
    }
  }
  return [...order, ...ids.filter((id) => !order.includes(id))];
}

interface SpaceGraph {
  byId: Map<string, SkillSummary>;
  ids: string[];
  parent: Map<string, string>;
  children: Map<string, string[]>;
  prerequisites: [string, string][];
}

function spaceGraph(skills: SkillSummary[], links: SkillLink[]): SpaceGraph {
  const byId = new Map(skills.map((skill) => [skill.id, skill]));
  const ids = skills.map((skill) => skill.id);
  const parent = new Map<string, string>();
  for (const link of links) {
    if (link.kind !== 'part_of' || !byId.has(link.from_id) || !byId.has(link.to_id)) continue;
    if (!parent.has(link.from_id)) parent.set(link.from_id, link.to_id);
  }
  // A part of a part of itself cannot be made (link_loop), but a skill in two parents can: the
  // first one wins, and a chain that would come back is cut.
  for (const id of ids) {
    const seen = new Set([id]);
    let at = parent.get(id);
    while (at !== undefined) {
      if (seen.has(at)) {
        parent.delete(id);
        break;
      }
      seen.add(at);
      at = parent.get(at);
    }
  }
  const children = new Map<string, string[]>();
  for (const id of ids) {
    const up = parent.get(id);
    if (up !== undefined) children.set(up, [...(children.get(up) ?? []), id]);
  }
  const prerequisites = links
    .filter(
      (link) => link.kind === 'prerequisite_of' && byId.has(link.from_id) && byId.has(link.to_id),
    )
    .map((link): [string, string] => [link.from_id, link.to_id]);
  return { byId, ids, parent, children, prerequisites };
}

/**
 * The path of a space: its skills in the order of their prerequisites, the first created first
 * otherwise. A skill with parts heads a unit, followed by its parts; it is a step itself only
 * when it has things to know of its own.
 */
export function skillPath(skills: SkillSummary[], links: SkillLink[]): PathStep[] {
  const graph = spaceGraph(skills, links);
  const steps: Omit<PathStep, 'index'>[] = [];

  // The ancestor of `id` among `level` (the skills ordered together).
  const ancestorIn = (id: string, level: Set<string>): string | null => {
    let at: string | undefined = id;
    while (at !== undefined && !level.has(at)) at = graph.parent.get(at);
    return at ?? null;
  };

  const place = (level: string[], unit: string | null) => {
    const set = new Set(level);
    const edges = graph.prerequisites
      .map(([from, to]): [string | null, string | null] => [
        ancestorIn(from, set),
        ancestorIn(to, set),
      ])
      .filter((edge): edge is [string, string] => edge[0] !== null && edge[1] !== null);
    for (const id of topological(level, edges)) {
      const skill = graph.byId.get(id);
      if (!skill) continue;
      const parts = graph.children.get(id) ?? [];
      if (parts.length === 0) {
        steps.push({ kind: 'skill', skill, unit });
        continue;
      }
      // A skill with parts at the top opens a unit; deeper, it is a step of its unit.
      const inside = unit ?? id;
      if (unit === null) steps.push({ kind: 'unit', skill, unit: inside });
      if (skill.items_total > 0 || unit !== null)
        steps.push({ kind: 'skill', skill, unit: inside });
      place(parts, inside);
    }
  };

  place(
    graph.ids.filter((id) => !graph.parent.has(id)),
    null,
  );
  const counts = { unit: 0, skill: 0 };
  return steps.map((step) => {
    const index = step.kind === 'unit' ? (counts.unit += 1) : counts.skill++;
    return { ...step, index };
  });
}

/** The steps of the path, by unit: each unit with what is inside it, then what comes after. */
export function pathSections(steps: PathStep[]): PathSection[] {
  const sections: PathSection[] = [];
  for (const step of steps) {
    if (step.kind === 'unit') {
      sections.push({ unit: step, steps: [] });
      continue;
    }
    const last = sections.at(-1);
    if (last && (last.unit?.skill.id ?? null) === step.unit) last.steps.push(step);
    else sections.push({ unit: null, steps: [step] });
  }
  return sections;
}

/**
 * A space whose prerequisites follow one line (each skill has one prerequisite at most, and opens
 * one at most) reads best as a path; otherwise as a tree.
 */
export function isLinear(skills: SkillSummary[], links: SkillLink[]): boolean {
  const graph = spaceGraph(skills, links);
  const into = new Map<string, number>();
  const out = new Map<string, number>();
  for (const [from, to] of graph.prerequisites) {
    out.set(from, (out.get(from) ?? 0) + 1);
    into.set(to, (into.get(to) ?? 0) + 1);
  }
  return [...into.values(), ...out.values()].every((count) => count <= 1);
}

/** The skill last worked on: the bubble « Tu en es là » sits on it. */
export function currentSkill(skills: SkillSummary[]): string | null {
  let best: SkillSummary | null = null;
  for (const skill of skills) {
    if (skill.last_worked_at === null) continue;
    if (best === null || skill.last_worked_at > (best.last_worked_at ?? '')) best = skill;
  }
  return best?.id ?? null;
}

export interface TreeNode {
  skill: SkillSummary;
  /** A skill of another space, linked to one of this space as a prerequisite. */
  external: boolean;
  x: number;
  y: number;
}

export interface TreeEdge {
  id: string;
  from: string;
  to: string;
  kind: 'prerequisite_of' | 'part_of';
}

export const TREE_GAP_X = 220;
export const TREE_GAP_Y = 140;

/**
 * The tree of a space: its skills, and the skills of other spaces that are their prerequisites or
 * need them (annex A5), in layers. A skill sits below its prerequisites and below the skill it
 * is part of; within a layer, near what leads to it.
 */
export function skillTree(
  spaceSkills: SkillSummary[],
  allSkills: SkillSummary[],
  links: SkillLink[],
): { nodes: TreeNode[]; edges: TreeEdge[] } {
  const here = new Set(spaceSkills.map((skill) => skill.id));
  const all = new Map(allSkills.map((skill) => [skill.id, skill]));
  const shown = new Set(here);
  for (const link of links) {
    if (link.kind !== 'prerequisite_of') continue;
    if (here.has(link.from_id) && all.has(link.to_id)) shown.add(link.to_id);
    if (here.has(link.to_id) && all.has(link.from_id)) shown.add(link.from_id);
  }
  const ids = allSkills.map((skill) => skill.id).filter((id) => shown.has(id));
  const edges: TreeEdge[] = links
    .filter(
      (link): link is SkillLink & { kind: TreeEdge['kind'] } =>
        (link.kind === 'prerequisite_of' || link.kind === 'part_of') &&
        shown.has(link.from_id) &&
        shown.has(link.to_id) &&
        (link.kind === 'prerequisite_of' || (here.has(link.from_id) && here.has(link.to_id))),
    )
    // A part hangs under its whole: drawn from the whole to the part.
    .map((link) => ({
      id: link.id,
      from: link.kind === 'part_of' ? link.to_id : link.from_id,
      to: link.kind === 'part_of' ? link.from_id : link.to_id,
      kind: link.kind,
    }));

  const order = topological(
    ids,
    edges.map((edge) => [edge.from, edge.to]),
  );
  const layer = new Map<string, number>();
  for (const id of order) {
    const above = edges
      .filter((edge) => edge.to === id)
      .map((edge) => (layer.get(edge.from) ?? -1) + 1);
    layer.set(id, Math.max(0, ...above));
  }

  const rows = new Map<number, string[]>();
  for (const id of order) {
    const row = layer.get(id) ?? 0;
    rows.set(row, [...(rows.get(row) ?? []), id]);
  }
  const x = new Map<string, number>();
  const nodes: TreeNode[] = [];
  for (const row of [...rows.keys()].sort((a, b) => a - b)) {
    const list = rows.get(row) ?? [];
    // Near the skills that lead to it: the mean place of what comes above.
    const place = (id: string) => {
      const from = edges.filter((edge) => edge.to === id).map((edge) => x.get(edge.from) ?? 0);
      return from.length === 0
        ? Number.POSITIVE_INFINITY
        : from.reduce((a, b) => a + b) / from.length;
    };
    const sorted = list
      .map((id, index) => ({ id, index, at: place(id) }))
      .sort((a, b) => a.at - b.at || a.index - b.index);
    const start = (-(sorted.length - 1) * TREE_GAP_X) / 2;
    sorted.forEach(({ id }, index) => {
      const skill = all.get(id);
      if (!skill) return;
      x.set(id, start + index * TREE_GAP_X);
      nodes.push({
        skill,
        external: !here.has(id),
        x: start + index * TREE_GAP_X,
        y: row * TREE_GAP_Y,
      });
    });
  }
  return { nodes, edges };
}

/** What a skill counts for its suggestion (rule 8.7), with its parts when it has some. */
export interface SkillTally {
  done: number;
  total: number;
  evidence: number;
  /** Its parts are counted with it. */
  withParts: boolean;
}

/**
 * The things to know of a skill and of all its parts, at every depth, and their evidence: a unit
 * such as « Kana » follows « Hiragana » and « Katakana ». The level stays the one chosen: this
 * only feeds the suggestion and the progress shown.
 */
export function skillTally(
  skillId: string,
  skills: SkillSummary[],
  links: SkillLink[],
): SkillTally {
  const byId = new Map(skills.map((skill) => [skill.id, skill]));
  const parts = new Map<string, string[]>();
  for (const link of links) {
    if (link.kind !== 'part_of') continue;
    parts.set(link.to_id, [...(parts.get(link.to_id) ?? []), link.from_id]);
  }
  const tally: SkillTally = { done: 0, total: 0, evidence: 0, withParts: false };
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const skill = byId.get(id);
    if (!skill) return;
    tally.done += Math.min(skill.items_done, skill.items_total);
    tally.total += skill.items_total;
    tally.evidence += skill.evidence_count;
    for (const part of parts.get(id) ?? []) {
      if (id === skillId && byId.has(part)) tally.withParts = true;
      visit(part);
    }
  };
  visit(skillId);
  return tally;
}
