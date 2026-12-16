import { LEVEL_NAMES } from '@damdipedia/shared';
import { Link } from 'react-router';
import type { SkillLink, SkillSummary } from '@/data/repo';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { skillsText } from '@/texts/skills';
import { currentSkill, pathSections, skillPath, skillTally, type PathStep } from './graph';
import { SkillBadge } from './SkillNode';
import { SkillProgress } from './SkillProgress';

/** The zigzag of the path, in pixels, one step after the other. */
const SHIFTS = [0, 56, 84, 56, 0, -56, -84, -56];

/**
 * The skills of a space as a path (spec 6.4): one after the other in the order of their
 * prerequisites, with « Tu en es là » on the skill last worked on. A unit is a frame: its head on
 * top, and inside, its parts; what is not part of it comes after the frame.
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
  const sections = pathSections(skillPath(skills, links));

  const node = (step: PathStep) => (
    <PathNode key={step.skill.id} step={step} spaceId={spaceId} openId={openId} here={here} />
  );

  return (
    <ol aria-label={skillsText.pathLabel} className="flex flex-col items-center gap-5 py-2">
      {sections.map((section) => {
        if (section.unit === null) return section.steps.map(node);
        const unit = section.unit;
        const title = unit.skill.title.trim() || common.untitled;
        const label = skillsText.unit(unit.index, title);
        const open = unit.skill.id === openId;
        const tally = skillTally(unit.skill.id, skills, links);
        return (
          <li
            key={`unit-${unit.skill.id}`}
            className={cn(
              'my-2 flex w-full max-w-[440px] flex-col gap-5 rounded-3xl border-2 p-3 pb-5',
              open ? 'border-primary' : 'border-border-strong',
            )}
          >
            <Link
              to={`/espaces/${spaceId}?competence=${unit.skill.id}`}
              aria-current={open ? 'true' : undefined}
              className={cn(
                'flex flex-col items-center gap-2 rounded-2xl border-2 px-5 py-3 text-center font-extrabold hover:bg-secondary hover:text-foreground',
                open
                  ? 'border-primary bg-accent text-foreground'
                  : 'border-border bg-card text-muted-foreground',
              )}
            >
              <span>{label}</span>
              <SkillProgress done={tally.done} total={tally.total} />
            </Link>
            <ol aria-label={label} className="flex flex-col items-center gap-5">
              {section.steps.map(node)}
            </ol>
          </li>
        );
      })}
    </ol>
  );
}

/** A skill on the path: its round face, its name, and the bubble when it was worked on last. */
function PathNode({
  step,
  spaceId,
  openId,
  here,
}: {
  step: PathStep;
  spaceId: string;
  openId: string | null;
  here: string | null;
}) {
  const title = step.skill.title.trim() || common.untitled;
  const open = step.skill.id === openId;
  // Inside a unit, the zigzag is narrower: so is the frame.
  const shift = (SHIFTS[step.index % SHIFTS.length] ?? 0) * (step.unit === null ? 1 : 0.6);
  return (
    <li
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
        <span className="max-w-[160px] text-center leading-tight font-extrabold">{title}</span>
      </Link>
    </li>
  );
}
