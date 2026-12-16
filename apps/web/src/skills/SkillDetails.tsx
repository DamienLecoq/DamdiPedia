import { readSkillLevel, type SkillLevel } from '@damdipedia/shared';
import { Card, CardTitle } from '@/components/common';
import { useSkills } from '@/data/queries';
import { skillsText } from '@/texts/skills';
import { SkillItems } from './SkillItems';
import { SkillLevelPicker } from './SkillLevelPicker';

/**
 * On the page of a skill: its things to know and its level. The level is saved with the other
 * fields of the page, as they are typed.
 */
export function SkillDetails({
  skillId,
  fields,
  onChooseLevel,
}: {
  skillId: string;
  fields: Record<string, unknown>;
  onChooseLevel: (level: SkillLevel) => void;
}) {
  const skills = useSkills();
  const summary = skills.data?.find((skill) => skill.id === skillId);
  const setOn = typeof fields.level_set_at === 'string' ? fields.level_set_at : null;

  return (
    <>
      <Card labelledBy="skill-items">
        <CardTitle id="skill-items">{skillsText.items}</CardTitle>
        <SkillItems skillId={skillId} />
      </Card>
      <Card labelledBy="skill-level">
        <CardTitle id="skill-level">{skillsText.level}</CardTitle>
        <SkillLevelPicker
          skillId={skillId}
          level={readSkillLevel(fields)}
          setOn={setOn}
          progress={{
            done: summary?.items_done ?? 0,
            total: summary?.items_total ?? 0,
            evidence: summary?.evidence_count ?? 0,
          }}
          onChoose={onChooseLevel}
        />
      </Card>
    </>
  );
}
