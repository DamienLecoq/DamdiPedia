import { readSkillLevel, type SkillLevel } from '@damdipedia/shared';
import { Card, CardTitle } from '@/components/common';
import { KeptHere } from '@/entry/KeptHere';
import { skillsText } from '@/texts/skills';
import { SkillItems } from './SkillItems';
import { SkillLevelPicker } from './SkillLevelPicker';
import { useSkillTally } from './useSkillTally';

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
  const tally = useSkillTally(skillId);
  const setOn = typeof fields.level_set_at === 'string' ? fields.level_set_at : null;

  return (
    <>
      <Card labelledBy="skill-items">
        <CardTitle id="skill-items">{skillsText.items}</CardTitle>
        <SkillItems skillId={skillId} />
        <KeptHere change={(one) => one.kind === 'check' && one.skillId === skillId} />
      </Card>
      <Card labelledBy="skill-level">
        <CardTitle id="skill-level">{skillsText.level}</CardTitle>
        <SkillLevelPicker
          skillId={skillId}
          level={readSkillLevel(fields)}
          setOn={setOn}
          progress={tally ?? { done: 0, total: 0, evidence: 0 }}
          withParts={tally?.withParts ?? false}
          onChoose={onChooseLevel}
        />
      </Card>
    </>
  );
}
