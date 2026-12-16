/**
 * Skills (spec 5, 6.4, 8.7): a skill is an entry of the system type 'skill' with things to know to
 * check and a level the user chooses. The app suggests a level from the things checked, without
 * the AI, and the AI profile lists the levels.
 *
 * The level names live here and not in the app's texts: the API Worker writes them into the AI
 * profile too.
 */

/** The 5 levels (spec 5). */
export const SKILL_LEVELS = [0, 1, 2, 3, 4] as const;
export type SkillLevel = (typeof SKILL_LEVELS)[number];

export const LEVEL_NAMES: Record<SkillLevel, string> = {
  0: 'Pas commencé',
  1: 'Découverte',
  2: 'En cours',
  3: 'À l’aise',
  4: 'Maîtrisé',
};

/** Fields of the skill type the app fills itself (spec 10.2): its screens show them their own way. */
export const SKILL_FIELD_KEYS: readonly string[] = ['level', 'level_suggested', 'level_set_at'];

export function isSkillLevel(value: unknown): value is SkillLevel {
  return typeof value === 'number' && (SKILL_LEVELS as readonly number[]).includes(value);
}

/** The level a skill's fields hold; 0 (not started) when there is none. */
export function readSkillLevel(fields: Record<string, unknown>): SkillLevel {
  const level = fields.level;
  return isSkillLevel(level) ? level : 0;
}

export interface SkillProgress {
  /** Things to know checked. */
  done: number;
  /** Things to know in all. */
  total: number;
  /** Entries linked as evidence. */
  evidence: number;
}

/**
 * The level the app suggests (spec 8.7), from the share of the things to know checked: none for a
 * skill without any.
 * - 0 %: not started; 1 to 25 %: discovery; 26 to 70 %: in progress; 71 to 99 %: at ease;
 * - 100 %, with at least one piece of evidence: mastered (at ease without one).
 */
export function suggestSkillLevel({ done, total, evidence }: SkillProgress): SkillLevel | null {
  if (total <= 0) return null;
  const checked = Math.min(Math.max(done, 0), total);
  if (checked === 0) return 0;
  if (checked === total) return evidence > 0 ? 4 : 3;
  // In whole percents, as the rule reads: 1 out of 4 is 25 %, 1 out of 3 is 34 %.
  const percent = Math.ceil((checked * 100) / total);
  if (percent <= 25) return 1;
  if (percent <= 70) return 2;
  return 3;
}

export interface ProfileSkill {
  title: string;
  level: SkillLevel;
  space_ids: string[];
}

/** At most this many characters of levels in the profile: the user's notes come after. */
const LEVELS_MAX = 700;

/**
 * The part of the AI profile written from the levels (spec 8.7), without the AI: for each space,
 * its skills and their level. A skill shared by two spaces is listed in the first one. Empty
 * without skills.
 */
export function profileFromSkills(
  spaces: { id: string; name: string }[],
  skills: ProfileSkill[],
): string {
  const lines: string[] = [];
  const listed = new Set<ProfileSkill>();
  for (const space of spaces) {
    const here = skills.filter(
      (skill) => !listed.has(skill) && skill.title.trim() !== '' && skill.space_ids[0] === space.id,
    );
    if (here.length === 0) continue;
    for (const skill of here) listed.add(skill);
    lines.push(
      `- ${space.name} : ${here.map((skill) => `${skill.title.trim()} (${LEVEL_NAMES[skill.level].toLowerCase()})`).join(', ')}`,
    );
  }
  if (lines.length === 0) return '';
  let text = `Niveaux, par espace :\n${lines.join('\n')}`;
  if (text.length > LEVELS_MAX) text = `${text.slice(0, LEVELS_MAX - 1).trimEnd()}…`;
  return text;
}
