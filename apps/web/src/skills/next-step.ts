import { suggestSkillLevel, type SkillLevel } from '@damdipedia/shared';
import type {
  NextLesson,
  NextStepSettings,
  SessionSummary,
  SkillItem,
  SkillLink,
  SkillSummary,
} from '@/data/repo';
import { localDay } from '@/lib/dates';
import { currentSkill, skillPath, skillTally, type SkillTally } from './graph';

/**
 * What to do next (spec 6.7): one idea at a time, from a simple rule, without the AI. In order:
 * 1. a thing to know not checked whose lesson was seen: does the user know it now?
 * 2. the next thing to know not checked yet (spec rule 2);
 * 3. the next lesson not seen of a playlist imported in the space (spec 8.8), unless the thing to
 *    know just proposed already points to it;
 * 4. a difficulty noted in a recent session (rule 3);
 * 5. a level suggestion that differs from the level chosen (rule 5).
 * Rules 1 (things to know "in progress", the cells of a grid) and 4 (an idea noted "for later" in
 * an entry) wait for what they read: the app has neither yet.
 */

/** « Autre idée » goes through this many, then back to the first. */
export const MAX_IDEAS = 3;
/** A session is recent for this many days after its day. */
export const RECENT_DAYS = 14;

export type Idea =
  | { kind: 'item'; key: string; skill: SkillSummary; item: SkillItem }
  | { kind: 'lesson'; key: string; lesson: NextLesson }
  | { kind: 'difficulty'; key: string; session: SessionSummary; day: string; text: string }
  | {
      kind: 'level';
      key: string;
      skill: SkillSummary;
      suggested: SkillLevel;
      tally: SkillTally;
    };

export interface NextStepData {
  skills: SkillSummary[];
  links: SkillLink[];
  /** The things to know not checked, of every skill. */
  openItems: SkillItem[];
  /** The sessions, the most recent first. */
  sessions: SessionSummary[];
  /** The next lesson of each imported playlist. */
  lessons: NextLesson[];
  settings: NextStepSettings;
  /** The user's day, YYYY-MM-DD. */
  today: string;
}

/** Days from `from` to `to`, both YYYY-MM-DD. */
function daysBetween(from: string, to: string): number {
  const time = (day: string) => {
    const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
    return Date.UTC(year, month - 1, date);
  };
  return Math.round((time(to) - time(from)) / 86_400_000);
}

/** The day of a session: its date, else the day it was told. */
function sessionDay(session: SessionSummary): string {
  return session.date ?? localDay(new Date(session.created_at));
}

function isRecent(session: SessionSummary, today: string): boolean {
  const days = daysBetween(sessionDay(session), today);
  return days >= 0 && days <= RECENT_DAYS;
}

/** Hidden: put aside today (« Pas maintenant »), or set aside for good (« C'est réglé »). */
function isHidden(key: string, settings: NextStepSettings, today: string): boolean {
  return settings.snoozed[key] === today || key in settings.done;
}

/** The first thing to know not checked of each skill. */
function firstOpenItems(items: SkillItem[]): Map<string, SkillItem> {
  const first = new Map<string, SkillItem>();
  for (const item of items) {
    if (item.done) continue;
    const known = first.get(item.skill_id);
    if (
      !known ||
      item.position < known.position ||
      (item.position === known.position && item.created_at < known.created_at)
    ) {
      first.set(item.skill_id, item);
    }
  }
  return first;
}

/** The skills of a space in the order of its path, each once. */
function pathOrder(spaceSkills: SkillSummary[], links: SkillLink[]): SkillSummary[] {
  const seen = new Set<string>();
  const order: SkillSummary[] = [];
  for (const step of skillPath(spaceSkills, links)) {
    if (seen.has(step.skill.id)) continue;
    seen.add(step.skill.id);
    order.push(step.skill);
  }
  // A unit without things to know of its own is no step: it still counts for its level.
  for (const skill of spaceSkills) if (!seen.has(skill.id)) order.push(skill);
  return order;
}

/** A thing to know not checked whose lesson the user marked seen. */
export function lessonSeen(item: SkillItem): boolean {
  return !item.done && item.resources.some((resource) => resource.seen === true);
}

/** The first thing to know, along the path, whose lesson was seen: worth checking now. */
function seenLessonItem(order: SkillSummary[], items: SkillItem[]): Idea | null {
  for (const skill of order) {
    const seen = items
      .filter((item) => item.skill_id === skill.id && lessonSeen(item))
      .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
    const item = seen[0];
    if (item) return itemIdea(skill, item);
  }
  return null;
}

function itemIdea(skill: SkillSummary, item: SkillItem): Idea {
  return { kind: 'item', key: `item:${item.id}`, skill, item };
}

function difficultyIdeas(sessions: SessionSummary[]): Idea[] {
  return sessions.flatMap((session) =>
    session.difficulties.map((text): Idea => ({
      kind: 'difficulty',
      key: `difficulty:${session.id}:${text}`,
      session,
      day: sessionDay(session),
      text,
    })),
  );
}

function levelIdea(skill: SkillSummary, data: NextStepData): Idea | null {
  const tally = skillTally(skill.id, data.skills, data.links);
  const suggested = suggestSkillLevel(tally);
  if (suggested === null || suggested === skill.level) return null;
  return { kind: 'level', key: `level:${skill.id}:${suggested}`, skill, suggested, tally };
}

/** The ideas still shown, each once, MAX_IDEAS at most. */
function keep(ideas: Idea[], data: NextStepData): Idea[] {
  const seen = new Set<string>();
  const kept: Idea[] = [];
  for (const idea of ideas) {
    if (seen.has(idea.key) || isHidden(idea.key, data.settings, data.today)) continue;
    seen.add(idea.key);
    kept.push(idea);
    if (kept.length === MAX_IDEAS) break;
  }
  return kept;
}

/**
 * The ideas of one space, by rule: a thing to know whose lesson was seen, the next thing to know
 * from the skill last worked on (then along the path, and back to its start), the next lesson of
 * its playlists, the difficulties of its recent sessions, the latest first, then the levels to look
 * at again, along the path.
 */
function spaceIdeas(spaceId: string, data: NextStepData, first: Map<string, SkillItem>): Idea[] {
  const spaceSkills = data.skills.filter((skill) => skill.space_ids.includes(spaceId));
  const order = pathOrder(spaceSkills, data.links);
  const ideas: Idea[] = [];

  const seen = seenLessonItem(order, data.openItems);
  if (seen) ideas.push(seen);

  const current = currentSkill(spaceSkills);
  const start = Math.max(
    0,
    order.findIndex((skill) => skill.id === current),
  );
  for (let step = 0; step < order.length; step += 1) {
    const skill = order[(start + step) % order.length];
    const item = skill && first.get(skill.id);
    if (skill && item) {
      ideas.push(itemIdea(skill, item));
      break;
    }
  }

  // A thing to know proposed with its lesson already leads to it.
  const pointed = new Set(
    ideas.flatMap((idea) =>
      idea.kind === 'item' ? idea.item.resources.map((resource) => resource.entry_id) : [],
    ),
  );
  for (const lesson of data.lessons) {
    if (lesson.space_ids.includes(spaceId) && !pointed.has(lesson.lesson_id))
      ideas.push({ kind: 'lesson', key: `lesson:${lesson.lesson_id}`, lesson });
  }

  ideas.push(
    ...difficultyIdeas(
      data.sessions.filter(
        (session) => session.space_ids.includes(spaceId) && isRecent(session, data.today),
      ),
    ),
  );

  for (const skill of order) {
    const idea = levelIdea(skill, data);
    if (idea) ideas.push(idea);
  }
  return ideas;
}

/** When a space was last active: a session told in it, or one of its skills worked on. */
function lastActive(spaceId: string, data: NextStepData): string {
  let latest = '';
  for (const session of data.sessions) {
    if (session.space_ids.includes(spaceId) && session.created_at > latest)
      latest = session.created_at;
  }
  for (const skill of data.skills) {
    if (
      skill.space_ids.includes(spaceId) &&
      skill.last_worked_at !== null &&
      skill.last_worked_at > latest
    )
      latest = skill.last_worked_at;
  }
  return latest;
}

/**
 * The ideas of « Aujourd'hui »: the space last active first (just after a guitar session, the idea
 * is about the guitar), then the others in their order. `spaceIds`: the spaces shown, archived
 * ones left out.
 */
export function todayIdeas(spaceIds: string[], data: NextStepData): Idea[] {
  if (data.settings.off) return [];
  const first = firstOpenItems(data.openItems);
  const known = new Set(data.skills.map((skill) => skill.id));
  for (const [skillId] of first) if (!known.has(skillId)) first.delete(skillId);
  const spaces = spaceIds
    .map((id, index) => ({ id, index, active: lastActive(id, data) }))
    .sort((a, b) => b.active.localeCompare(a.active) || a.index - b.index);
  return keep(
    spaces.flatMap((space) => spaceIdeas(space.id, data, first)),
    data,
  );
}

/**
 * The ideas of a skill's panel: its next thing to know (for a skill with parts, the next of its
 * parts along the path when it has none of its own), the difficulties of the recent sessions that
 * prove it, then its level.
 */
export function skillIdeas(
  skillId: string,
  spaceId: string,
  evidenceIds: ReadonlySet<string>,
  data: NextStepData,
): Idea[] {
  if (data.settings.off) return [];
  const skill = data.skills.find((candidate) => candidate.id === skillId);
  if (!skill) return [];
  const first = firstOpenItems(data.openItems);
  const ideas: Idea[] = [];

  const seen = seenLessonItem([skill], data.openItems);
  if (seen) ideas.push(seen);
  const own = first.get(skill.id);
  if (own) {
    ideas.push(itemIdea(skill, own));
  } else {
    const parts = new Set<string>();
    const visit = (id: string) => {
      for (const link of data.links) {
        if (link.kind !== 'part_of' || link.to_id !== id || parts.has(link.from_id)) continue;
        parts.add(link.from_id);
        visit(link.from_id);
      }
    };
    visit(skill.id);
    const spaceSkills = data.skills.filter((candidate) => candidate.space_ids.includes(spaceId));
    for (const part of pathOrder(spaceSkills, data.links)) {
      const item = parts.has(part.id) ? first.get(part.id) : undefined;
      if (item) {
        ideas.push(itemIdea(part, item));
        break;
      }
    }
  }

  ideas.push(
    ...difficultyIdeas(
      data.sessions.filter(
        (session) => evidenceIds.has(session.id) && isRecent(session, data.today),
      ),
    ),
  );

  const level = levelIdea(skill, data);
  if (level) ideas.push(level);
  return keep(ideas, data);
}

/** Puts an idea aside until tomorrow (« Pas maintenant »), and forgets what no longer counts. */
export function snooze(settings: NextStepSettings, key: string, today: string): NextStepSettings {
  return prune({ ...settings, snoozed: { ...settings.snoozed, [key]: today } }, today);
}

/** Sets a difficulty aside for good (« C'est réglé »). */
export function setAside(settings: NextStepSettings, key: string, today: string): NextStepSettings {
  return prune({ ...settings, done: { ...settings.done, [key]: today } }, today);
}

/**
 * Forgets the ideas put aside on another day, and the difficulties set aside long enough ago that
 * their session is no longer recent.
 */
export function prune(settings: NextStepSettings, today: string): NextStepSettings {
  return {
    off: settings.off,
    snoozed: Object.fromEntries(
      Object.entries(settings.snoozed).filter(([, day]) => day === today),
    ),
    done: Object.fromEntries(
      Object.entries(settings.done).filter(([, day]) => daysBetween(day, today) <= RECENT_DAYS),
    ),
  };
}
