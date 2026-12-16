import { useSkillLinks, useSkills } from '@/data/queries';
import { skillTally, type SkillTally } from './graph';

/** The tally of a skill and its parts; its own things to know until the links are read. */
export function useSkillTally(skillId: string): SkillTally | null {
  const skills = useSkills();
  const links = useSkillLinks();
  if (!skills.data) return null;
  return skillTally(skillId, skills.data, links.data ?? []);
}
