import { LEVEL_NAMES } from '@damdipedia/shared';
import { Plus } from 'lucide-react';
import { Link } from 'react-router';
import { LoadError, Loading } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useSkills } from '@/data/queries';
import type { SkillSummary } from '@/data/repo';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { skillsText } from '@/texts/skills';

/** The things checked out of all: a plain bar, a fact and never a goal (P2). */
export function SkillProgress({ done, total }: { done: number; total: number }) {
  if (total === 0) return null;
  return (
    <div
      role="img"
      aria-label={skillsText.progressLabel(done, total)}
      className="h-2 w-full overflow-hidden rounded-full bg-border"
    >
      <div
        className="h-full rounded-full bg-primary"
        style={{ width: `${(done * 100) / total}%` }}
      />
    </div>
  );
}

/** The skills of a space (spec 6.4): each opens in its panel, beside the list. */
export function SkillList({
  spaceId,
  openId,
  onNew,
}: {
  spaceId: string;
  /** The skill open in the panel, if any. */
  openId: string | null;
  onNew: () => void;
}) {
  const skills = useSkills();

  return (
    <section aria-labelledby="space-skills" className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <h2 id="space-skills" className="flex-1 text-[22px] font-extrabold">
          {skillsText.title}
        </h2>
        <Button variant="outline" size="sm" onClick={onNew}>
          <Plus aria-hidden="true" className="size-5" />
          {skillsText.newSkill}
        </Button>
      </div>
      {skills.isPending ? (
        <Loading />
      ) : skills.isError ? (
        <LoadError error={skills.error} onRetry={() => void skills.refetch()} />
      ) : (
        <SkillRows
          skills={skills.data.filter((skill) => skill.space_ids.includes(spaceId))}
          spaceId={spaceId}
          openId={openId}
        />
      )}
    </section>
  );
}

function SkillRows({
  skills,
  spaceId,
  openId,
}: {
  skills: SkillSummary[];
  spaceId: string;
  openId: string | null;
}) {
  if (skills.length === 0) {
    return (
      <div className="flex flex-col gap-2 rounded-2xl border-2 border-dashed border-border p-6 text-muted-foreground">
        <p className="font-extrabold text-sidebar-foreground">{skillsText.none}</p>
        <p>{skillsText.intro}</p>
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-2">
      {skills.map((skill) => {
        const open = skill.id === openId;
        const title = skill.title.trim() || common.untitled;
        return (
          <li key={skill.id}>
            <Link
              to={`/espaces/${spaceId}?competence=${skill.id}`}
              aria-current={open ? 'true' : undefined}
              className={cn(
                'flex flex-col gap-3 rounded-xl border-2 p-4 hover:bg-secondary',
                open ? 'border-primary bg-accent' : 'border-border bg-card',
              )}
            >
              <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="flex-1 font-extrabold">{title}</span>
                <span className="text-[15px] font-bold text-muted-foreground">
                  {LEVEL_NAMES[skill.level]}
                </span>
              </span>
              <span className="flex items-center gap-3 text-[15px] text-muted-foreground">
                <span className="shrink-0">
                  {skillsText.progress(skill.items_done, skill.items_total)}
                </span>
                <SkillProgress done={skill.items_done} total={skill.items_total} />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
