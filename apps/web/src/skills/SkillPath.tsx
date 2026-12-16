import { LEVEL_NAMES } from '@damdipedia/shared';
import { Link } from 'react-router';
import type { SkillLink, SkillSummary } from '@/data/repo';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { skillsText } from '@/texts/skills';
import { currentSkill, skillPath, skillTally } from './graph';
import { SkillBadge } from './SkillNode';
import { SkillProgress } from './SkillProgress';

/** The zigzag of the path, in pixels, one step after the other. */
const SHIFTS = [0, 56, 84, 56, 0, -56, -84, -56];

/**
 * The skills of a space as a path (spec 6.4): one after the other in the order of their
 * prerequisites, by units, with « Tu en es là » on the skill last worked on.
 */
export function SkillPath({
  spaceId,
  skills,
  links,
  openId,
}: {
  spaceId: string;
  skills: SkillSummary[];
  links: SkillLink[];
  openId: string | null;
}) {
  const here = currentSkill(skills);
  const steps = skillPath(skills, links);

  return (
    <ol aria-label={skillsText.pathLabel} className="flex flex-col items-center gap-5 py-2">
      {steps.map((step) => {
        const title = step.skill.title.trim() || common.untitled;
        if (step.kind === 'unit') {
          const open = step.skill.id === openId;
          const tally = skillTally(step.skill.id, skills, links);
          return (
            <li key={`unit-${step.skill.id}`} className="mt-3 flex w-full max-w-[420px]">
              <Link
                to={`/espaces/${spaceId}?competence=${step.skill.id}`}
                aria-current={open ? 'true' : undefined}
                className={cn(
                  'flex flex-1 flex-col items-center gap-2 rounded-2xl border-2 px-5 py-3 text-center font-extrabold hover:bg-secondary hover:text-foreground',
                  open
                    ? 'border-primary bg-accent text-foreground'
                    : 'border-border bg-card text-muted-foreground',
                )}
              >
                <span>{skillsText.unit(step.index, title)}</span>
                <SkillProgress done={tally.done} total={tally.total} />
              </Link>
            </li>
          );
        }
        const open = step.skill.id === openId;
        const shift = SHIFTS[step.index % SHIFTS.length] ?? 0;
        return (
          <li
            key={step.skill.id}
            className="flex flex-col items-center gap-2"
            style={{ transform: `translateX(${shift}px)` }}
          >
            {step.skill.id === here && (
              <span className="relative rounded-xl bg-primary px-3 py-1.5 text-[15px] font-extrabold text-primary-foreground after:absolute after:top-full after:left-1/2 after:-translate-x-1/2 after:border-8 after:border-transparent after:border-t-primary">
                {skillsText.youAreHere}
              </span>
            )}
            <Link
              to={`/espaces/${spaceId}?competence=${step.skill.id}`}
              aria-current={open ? 'true' : undefined}
              aria-label={skillsText.node(title, LEVEL_NAMES[step.skill.level])}
              className="flex flex-col items-center gap-2 rounded-2xl p-1 outline-none focus-visible:ring-4 focus-visible:ring-ring"
            >
              <SkillBadge level={step.skill.level} open={open} />
              <span className="max-w-[160px] text-center leading-tight font-extrabold">
                {title}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
