import type { Space } from '@damdipedia/shared';
import { lazy, Suspense, useState } from 'react';
import type { SkillLink, SkillSummary } from '@/data/repo';
import { cn } from '@/lib/utils';
import { skillsText } from '@/texts/skills';
import { isLinear } from './graph';
import { SkillPath } from './SkillPath';

// React Flow is heavy: it loads with the first tree shown.
const SkillTree = lazy(() => import('./SkillTree'));

type Display = 'path' | 'tree';

const displayKey = (spaceId: string) => `damdipedia:skill-display:${spaceId}`;

function savedDisplay(spaceId: string): Display | null {
  try {
    const value = localStorage.getItem(displayKey(spaceId));
    return value === 'path' || value === 'tree' ? value : null;
  } catch {
    return null;
  }
}

function saveDisplay(spaceId: string, display: Display): void {
  try {
    localStorage.setItem(displayKey(spaceId), display);
  } catch {
    // Storage blocked: the display chosen lasts until the page is left.
  }
}

/** A prerequisite to or from a skill of another space: only the tree shows it (annex A5). */
function linksElsewhere(spaceSkills: SkillSummary[], links: SkillLink[]): boolean {
  const here = new Set(spaceSkills.map((skill) => skill.id));
  return links.some(
    (link) => link.kind === 'prerequisite_of' && here.has(link.from_id) !== here.has(link.to_id),
  );
}

/**
 * The skills of a space, as a path or as a tree (spec 6.4). A line of prerequisites reads as a
 * path; branches, or skills shared with other spaces, as a tree. The choice made is kept for the
 * space.
 */
export function SkillMap({
  spaceId,
  skills,
  links,
  spaces,
  openId,
}: {
  spaceId: string;
  /** Every skill, of every space. */
  skills: SkillSummary[];
  links: SkillLink[];
  spaces: Space[];
  openId: string | null;
}) {
  const spaceSkills = skills.filter((skill) => skill.space_ids.includes(spaceId));
  const [chosen, setChosen] = useState<Display | null>(() => savedDisplay(spaceId));
  const display: Display =
    chosen ??
    (isLinear(spaceSkills, links) && !linksElsewhere(spaceSkills, links) ? 'path' : 'tree');

  function choose(next: Display) {
    setChosen(next);
    saveDisplay(spaceId, next);
  }

  return (
    <section aria-labelledby="space-skills" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <h2 id="space-skills" className="flex-1 text-[22px] font-extrabold">
          {skillsText.title}
        </h2>
        {spaceSkills.length > 0 && (
          <div
            role="group"
            aria-label={skillsText.display}
            className="flex rounded-xl border-2 border-border bg-card p-1"
          >
            {(['path', 'tree'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={display === value}
                onClick={() => choose(value)}
                className={cn(
                  'min-h-10 rounded-lg px-4 font-extrabold',
                  display === value
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
                )}
              >
                {value === 'path' ? skillsText.path : skillsText.tree}
              </button>
            ))}
          </div>
        )}
      </div>

      {spaceSkills.length === 0 ? (
        <div className="flex flex-col gap-2 rounded-2xl border-2 border-dashed border-border p-6 text-muted-foreground">
          <p className="font-extrabold text-sidebar-foreground">{skillsText.none}</p>
          <p>{skillsText.intro}</p>
        </div>
      ) : display === 'path' ? (
        <SkillPath spaceId={spaceId} skills={spaceSkills} links={links} openId={openId} />
      ) : (
        <Suspense fallback={<p className="text-muted-foreground">{skillsText.treeLoading}</p>}>
          <SkillTree
            spaceId={spaceId}
            spaceSkills={spaceSkills}
            allSkills={skills}
            links={links}
            spaces={spaces}
            openId={openId}
          />
        </Suspense>
      )}
    </section>
  );
}
