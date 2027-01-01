import { LEVEL_NAMES, type SkillLevel } from '@damdipedia/shared';
import { ChevronDown, ExternalLink, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useUserId } from '@/auth/auth-context';
import { LoadError, Loading } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useSkills } from '@/data/queries';
import type { SkillSummary } from '@/data/repo';
import { keepFields } from '@/entry/kept-edits';
import { KeptHere } from '@/entry/KeptHere';
import { localDay } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { skillsText } from '@/texts/skills';
import { SkillEvidence } from './SkillEvidence';
import { SkillItems } from './SkillItems';
import { SkillProgress } from './SkillProgress';
import { SkillLevelPicker } from './SkillLevelPicker';
import { SkillLinks } from './SkillLinks';
import { CoachPath } from './CoachPath';
import { SkillNextStep } from './NextStep';
import { StartTraining } from '../training/StartTraining';
import { useSkillTally } from './useSkillTally';

type Section = 'items' | 'level' | 'evidence' | 'links';

/**
 * A skill, in a panel beside the list of its space (spec 6.4): the essentials first (its level and
 * what is checked), the rest folded, one section open at a time. On a narrow screen, it covers the
 * page.
 */
export function SkillPanel({
  skillId,
  spaceId,
  onClose,
}: {
  skillId: string;
  /** The space whose path or tree is beside it. */
  spaceId: string;
  onClose: () => void;
}) {
  const skills = useSkills();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const skill = skills.data?.find((candidate) => candidate.id === skillId);
  const ready = skill !== undefined;

  // The panel takes the focus when it opens, or shows another skill.
  useEffect(() => {
    titleRef.current?.focus();
  }, [skillId, ready]);

  return (
    <aside
      aria-labelledby="skill-panel-title"
      // Beside the sidebar on a computer, and its « Retour »; over the whole screen of a phone.
      className="fixed inset-0 z-40 overflow-y-auto bg-background md:left-[220px] xl:left-auto xl:w-[460px] xl:border-l-2 xl:border-border xl:shadow-[0_0_32px_rgb(0_0_0/0.35)]"
      onKeyDown={(event) => {
        // Échap closes it, unless a menu of the panel (rendered elsewhere) handled it.
        if (
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          event.currentTarget.contains(event.target as Node)
        ) {
          onClose();
        }
      }}
    >
      {/* On a phone the bottom bar stays over the panel: room for it, and for the notch. */}
      <div className="flex flex-col gap-6 px-6 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom))] md:pt-6 md:pb-10">
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="text-[15px] font-extrabold text-muted-foreground">{skillsText.panel}</p>
            <h2
              id="skill-panel-title"
              ref={titleRef}
              tabIndex={-1}
              className="text-[26px] leading-tight font-extrabold break-words outline-none"
            >
              {skill ? skill.title.trim() || common.untitled : skillsText.panel}
            </h2>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="size-10 shrink-0 px-0"
            aria-label={skillsText.close}
            onClick={onClose}
          >
            <X aria-hidden="true" className="size-5" />
          </Button>
        </div>

        {skills.isPending ? (
          <Loading />
        ) : skills.isError ? (
          <LoadError error={skills.error} onRetry={() => void skills.refetch()} />
        ) : skill ? (
          <SkillBody key={skill.id} skill={skill} spaceId={spaceId} />
        ) : (
          <p className="text-muted-foreground">{skillsText.notFound}</p>
        )}
      </div>
    </aside>
  );
}

function SkillBody({ skill, spaceId }: { skill: SkillSummary; spaceId: string }) {
  const [open, setOpen] = useState<Section | null>('items');
  const userId = useUserId();
  const tally = useSkillTally(skill.id) ?? {
    done: skill.items_done,
    total: skill.items_total,
    evidence: skill.evidence_count,
    withParts: false,
  };

  return (
    <>
      <div className="flex flex-col gap-3 rounded-2xl border-2 border-border bg-card p-5">
        <p className="text-[22px] font-extrabold">{LEVEL_NAMES[skill.level]}</p>
        <p className="text-muted-foreground">
          {(tally.withParts ? skillsText.progressWithParts : skillsText.progress)(
            tally.done,
            tally.total,
          )}
        </p>
        <SkillProgress done={tally.done} total={tally.total} />
        <KeptHere
          edit={(one) => one.entryId === skill.id}
          change={(one) => one.kind === 'check' && one.skillId === skill.id}
        />
      </div>

      <StartTraining
        className="self-start"
        target={{ kind: 'skill', id: skill.id, title: skill.title, level: skill.level }}
        spaceId={spaceId}
      />
      <SkillNextStep skillId={skill.id} spaceId={spaceId} />
      <CoachPath skill={skill} />

      <div className="flex flex-col gap-3">
        <Fold id="items" title={skillsText.items} open={open} onOpen={setOpen}>
          <SkillItems skillId={skill.id} />
        </Fold>
        <Fold id="level" title={skillsText.level} open={open} onOpen={setOpen}>
          <SkillLevelPicker
            skillId={skill.id}
            level={skill.level}
            setOn={skill.level_set_at}
            progress={tally}
            withParts={tally.withParts}
            onChoose={(level: SkillLevel) =>
              keepFields(userId, skill, { ...skill.fields, level, level_set_at: localDay() })
            }
          />
        </Fold>
        <Fold id="evidence" title={skillsText.evidence} open={open} onOpen={setOpen}>
          <SkillEvidence skillId={skill.id} />
        </Fold>
        <Fold id="links" title={skillsText.links} open={open} onOpen={setOpen}>
          <SkillLinks skill={skill} spaceId={spaceId} />
        </Fold>
      </div>

      <Link
        to={`/fiches/${skill.id}`}
        className="inline-flex items-center gap-2 self-start font-extrabold text-muted-foreground hover:text-foreground"
      >
        <ExternalLink aria-hidden="true" className="size-[18px]" />
        {skillsText.openEntry}
      </Link>
    </>
  );
}

/** A folded section: opening one closes the others. */
function Fold({
  id,
  title,
  open,
  onOpen,
  children,
}: {
  id: Section;
  title: string;
  open: Section | null;
  onOpen: (section: Section | null) => void;
  children: ReactNode;
}) {
  const contentId = useId();
  const expanded = open === id;
  return (
    <section className="rounded-2xl border-2 border-border bg-card">
      <h3>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={() => onOpen(expanded ? null : id)}
          className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-5 text-left text-[17px] font-extrabold hover:bg-secondary"
        >
          <span className="flex-1">{title}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              'size-5 text-muted-foreground transition-transform',
              expanded && 'rotate-180',
            )}
          />
        </button>
      </h3>
      {expanded && (
        <div id={contentId} className="flex flex-col gap-4 px-5 pt-1 pb-5">
          {children}
        </div>
      )}
    </section>
  );
}
