import { LESSON_FIELDS, LEVEL_NAMES } from '@damdipedia/shared';
import { Fragment, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useUserId } from '@/auth/auth-context';
import { Card, CardTitle, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  useNextLessons,
  useNextStepSettings,
  useOpenSkillItems,
  useSaveNextStepSettings,
  useSessions,
  useSkillEvidence,
  useSkillLinks,
  useSkills,
  useSpaces,
} from '@/data/queries';
import type { ItemResource } from '@/data/repo';
import { keepCheck } from '@/entry/kept-changes';
import { keepFields } from '@/entry/kept-edits';
import { justSeen } from '@/entry/kept-view';
import { formatCalendarDay, localDay } from '@/lib/dates';
import { resultPath } from '@/search/describe';
import { common } from '@/texts/common';
import { describeError } from '@/texts/errors';
import { nextStepText } from '@/texts/next-step';
import { trainingText } from '@/texts/training';
import { StartTraining } from '@/training/StartTraining';
import { resourceLabel } from './item-resource';
import {
  lessonSeen,
  setAside,
  skillIdeas,
  snooze,
  todayIdeas,
  type Idea,
  type NextStepData,
} from './next-step';

/** What the rule reads; null while any of it loads, or when it cannot be read. */
function useNextStepData(): NextStepData | null {
  const settings = useNextStepSettings();
  const off = settings.data?.off ?? true;
  const skills = useSkills();
  const links = useSkillLinks();
  const openItems = useOpenSkillItems(!off);
  const sessions = useSessions();
  const lessons = useNextLessons(!off);
  if (!settings.data || !skills.data || !links.data || !sessions.data) return null;
  if (settings.data.off) {
    return {
      skills: [],
      links: [],
      openItems: [],
      sessions: [],
      lessons: [],
      settings: settings.data,
      today: localDay(),
    };
  }
  if (!openItems.data || !lessons.data) return null;
  return {
    skills: skills.data,
    links: links.data,
    openItems: openItems.data,
    sessions: sessions.data,
    lessons: lessons.data,
    settings: settings.data,
    today: localDay(),
  };
}

/**
 * « Une idée pour la suite », at the top of « Aujourd'hui » (spec 6.7). It shows nothing while it
 * loads, when it is turned off, or when no rule applies: the app does not make up a task.
 */
export function TodayIdea() {
  const spaces = useSpaces();
  const data = useNextStepData();
  if (!data || !spaces.data) return null;
  const shown = spaces.data.filter((space) => space.archived_at === null).map((space) => space.id);
  const ideas = todayIdeas(shown, data);
  if (ideas.length === 0) return null;
  return (
    <Card labelledBy="next-step-title">
      <CardTitle id="next-step-title">{nextStepText.todayTitle}</CardTitle>
      <IdeaCarousel ideas={ideas} data={data} skillId={null} />
    </Card>
  );
}

/** « Prochaine étape », in the panel of a skill (spec 6.4): nothing when it is turned off. */
export function SkillNextStep({ skillId, spaceId }: { skillId: string; spaceId: string }) {
  const data = useNextStepData();
  const evidence = useSkillEvidence(skillId);
  if (!data || data.settings.off || !evidence.data) return null;
  const sessions = new Set(
    evidence.data.filter((row) => row.system_kind === 'session').map((row) => row.entry_id),
  );
  const ideas = skillIdeas(skillId, spaceId, sessions, data);
  return (
    <section
      aria-labelledby="skill-next-step"
      className="flex flex-col gap-3 rounded-2xl border-2 border-border bg-card p-5"
    >
      <h3 id="skill-next-step" className="text-[17px] font-extrabold">
        {nextStepText.panelTitle}
      </h3>
      {ideas.length === 0 ? (
        <p className="text-muted-foreground">{nextStepText.nothing}</p>
      ) : (
        <IdeaCarousel ideas={ideas} data={data} skillId={skillId} />
      )}
    </section>
  );
}

/**
 * One idea at a time, with its reason and the one button that acts on it. « Autre idée » shows the
 * next (MAX_IDEAS at most, then back to the first); « Pas maintenant » puts it aside until tomorrow.
 * `skillId`: the skill whose panel shows it, null on « Aujourd'hui ».
 */
function IdeaCarousel({
  ideas,
  data,
  skillId,
}: {
  ideas: Idea[];
  data: NextStepData;
  skillId: string | null;
}) {
  const [index, setIndex] = useState(0);
  const save = useSaveNextStepSettings();
  const idea = ideas[index % ideas.length];
  if (!idea) return null;

  return (
    <div className="flex flex-col gap-4">
      <div aria-live="polite" className="flex flex-col gap-1">
        <p className="text-[19px] font-extrabold break-words">{ideaTitle(idea)}</p>
        <p className="text-muted-foreground">
          <IdeaReason idea={idea} skillId={skillId} />
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <IdeaAction key={idea.key} idea={idea} data={data} primary={skillId !== null} />
        {ideas.length > 1 && (
          <Button variant="outline" size="sm" onClick={() => setIndex((index + 1) % ideas.length)}>
            {nextStepText.other}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => save.mutate(snooze(data.settings, idea.key, data.today))}
        >
          {nextStepText.notNow}
        </Button>
      </div>
      {save.isError && <Problem>{describeError(save.error)}</Problem>}
    </div>
  );
}

function ideaTitle(idea: Idea): string {
  switch (idea.kind) {
    case 'item':
      return idea.item.label;
    case 'lesson':
      return idea.lesson.lesson_title.trim() || common.untitled;
    case 'difficulty':
      return idea.text;
    case 'level':
      return nextStepText.levelTitle(idea.skill.title.trim() || common.untitled);
  }
}

/** A skill named in a reason: a link to its panel, unless that panel shows the idea. */
function SkillName({
  id,
  title,
  spaceIds,
  skillId,
}: {
  id: string;
  title: string;
  spaceIds: string[];
  skillId: string | null;
}): ReactNode {
  const name = `« ${title.trim() || common.untitled} »`;
  const spaceId = spaceIds[0];
  if (id === skillId || spaceId === undefined) return name;
  return (
    <Link
      to={`/espaces/${spaceId}?competence=${id}`}
      className="font-bold text-info underline underline-offset-4 hover:text-[#b8d8ff]"
    >
      {name}
    </Link>
  );
}

function IdeaReason({ idea, skillId }: { idea: Idea; skillId: string | null }) {
  switch (idea.kind) {
    case 'item': {
      const skill = (
        <SkillName
          id={idea.skill.id}
          title={idea.skill.title}
          spaceIds={idea.skill.space_ids}
          skillId={skillId}
        />
      );
      const { resources } = idea.item;
      const seen = resources.find((resource) => resource.seen === true);
      if (seen && lessonSeen(idea.item))
        return (
          <>
            {nextStepText.itemLessonSeen} <ResourceName resource={seen} />
            {nextStepText.itemLessonSeenThen} {skill} ?
          </>
        );
      // Two resources at most here: the panel of the skill shows them all.
      const shown = resources.slice(0, 2);
      return (
        <>
          {nextStepText.itemReason} {skill}.
          {shown.length > 0 && (
            <>
              {' '}
              {nextStepText.itemWhere}{' '}
              {shown.map((resource, index) => (
                <Fragment key={`${resource.entry_id}-${resource.file_id}-${resource.page}`}>
                  {index > 0 && nextStepText.itemAnd}
                  <ResourceName resource={resource} />
                </Fragment>
              ))}
              {resources.length > shown.length &&
                nextStepText.itemMore(resources.length - shown.length)}
              .
            </>
          )}
        </>
      );
    }
    case 'lesson':
      return (
        <>
          {nextStepText.lessonReason}{' '}
          <Link
            to={`/fiches/${idea.lesson.playlist_id}`}
            className="font-bold text-info underline underline-offset-4 hover:text-[#b8d8ff]"
          >
            « {idea.lesson.playlist_title.trim() || common.untitled} »
          </Link>
          {nextStepText.lessonsLeft(idea.lesson.remaining)}
        </>
      );
    case 'difficulty':
      return (
        <>
          {nextStepText.difficultyReason}{' '}
          <Link
            to={`/fiches/${idea.session.id}`}
            className="font-bold text-info underline underline-offset-4 hover:text-[#b8d8ff]"
          >
            {formatCalendarDay(idea.day)}
          </Link>
          .
        </>
      );
    case 'level':
      return nextStepText.levelReason(
        LEVEL_NAMES[idea.skill.level],
        idea.tally.done,
        idea.tally.total,
        LEVEL_NAMES[idea.suggested],
      );
  }
}

/** The one button of an idea: check the thing to know, set the difficulty aside, take the level. */
function IdeaAction({ idea, data, primary }: { idea: Idea; data: NextStepData; primary: boolean }) {
  const variant = primary ? 'primary' : 'outline';
  switch (idea.kind) {
    case 'item':
      return <CheckItem idea={idea} variant={variant} />;
    case 'lesson':
      return <MarkLessonSeen idea={idea} variant={variant} />;
    case 'difficulty':
      return <SetDifficultyAside idea={idea} data={data} variant={variant} />;
    case 'level':
      return <TakeLevel idea={idea} data={data} variant={variant} />;
  }
}

type Variant = 'primary' | 'outline';

function ActionError({ error }: { error: unknown }) {
  return (
    <div className="basis-full">
      <Problem>{describeError(error)}</Problem>
    </div>
  );
}

/** The lesson or the page of a thing to know, as a link. */
function ResourceName({ resource }: { resource: ItemResource }) {
  return (
    <Link
      to={resultPath(resource)}
      className="font-bold text-info underline underline-offset-4 hover:text-[#b8d8ff]"
    >
      « {resourceLabel(resource)} »
    </Link>
  );
}

/**
 * A thing to know checked: kept on this device first, then sent (step 13), like a lesson seen and a
 * level taken. The idea leaves at once.
 */
function CheckItem({ idea, variant }: { idea: Extract<Idea, { kind: 'item' }>; variant: Variant }) {
  const userId = useUserId();
  // The first lesson not seen yet, else the first resource.
  const resource =
    idea.item.resources.find((candidate) => candidate.seen === false) ?? idea.item.resources[0];
  const known = lessonSeen(idea.item);
  const spaceId = idea.skill.space_ids[0];
  return (
    <>
      {resource && !known && (
        <Link
          to={resultPath(resource)}
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          {resource.file_id === null ? nextStepText.itemOpenLesson : nextStepText.itemOpenPage}
        </Link>
      )}
      <Button
        variant={variant}
        size="sm"
        onClick={() =>
          keepCheck(userId, {
            id: idea.item.id,
            skillId: idea.skill.id,
            title: idea.skill.title,
            done: true,
          })
        }
      >
        {known ? nextStepText.itemKnown : nextStepText.itemSeen}
      </Button>
      {spaceId && (
        // Practise it before checking it (spec 6.6: « S'entraîner » from a next step).
        <StartTraining
          size="sm"
          target={{
            kind: 'skill',
            id: idea.skill.id,
            title: idea.skill.title,
            level: idea.skill.level,
            itemId: idea.item.id,
          }}
          spaceId={spaceId}
          label={trainingText.startOn(idea.item.label)}
        />
      )}
    </>
  );
}

/** The lesson stays until the one after it in its playlist is read. */
function MarkLessonSeen({
  idea,
  variant,
}: {
  idea: Extract<Idea, { kind: 'lesson' }>;
  variant: Variant;
}) {
  const userId = useUserId();
  const { lesson_id, lesson_title, lesson_fields } = idea.lesson;
  return (
    <>
      <Link
        to={`/fiches/${lesson_id}`}
        className={buttonVariants({ variant: 'outline', size: 'sm' })}
      >
        {nextStepText.lessonOpen}
      </Link>
      <Button
        variant={variant}
        size="sm"
        disabled={justSeen(idea.lesson)}
        onClick={() =>
          keepFields(
            userId,
            { id: lesson_id, title: lesson_title, fields: lesson_fields },
            { ...lesson_fields, [LESSON_FIELDS.seen]: true },
          )
        }
      >
        {nextStepText.lessonSeen}
      </Button>
    </>
  );
}

function SetDifficultyAside({
  idea,
  data,
  variant,
}: {
  idea: Extract<Idea, { kind: 'difficulty' }>;
  data: NextStepData;
  variant: Variant;
}) {
  const save = useSaveNextStepSettings();
  return (
    <>
      <Button
        variant={variant}
        size="sm"
        disabled={save.isPending}
        onClick={() => save.mutate(setAside(data.settings, idea.key, data.today))}
      >
        {nextStepText.difficultyDone}
      </Button>
      {save.isError && <ActionError error={save.error} />}
    </>
  );
}

function TakeLevel({
  idea,
  data,
  variant,
}: {
  idea: Extract<Idea, { kind: 'level' }>;
  data: NextStepData;
  variant: Variant;
}) {
  const userId = useUserId();
  const { skill, suggested } = idea;
  return (
    <Button
      variant={variant}
      size="sm"
      onClick={() =>
        keepFields(userId, skill, { ...skill.fields, level: suggested, level_set_at: data.today })
      }
    >
      {nextStepText.levelTake(LEVEL_NAMES[suggested])}
    </Button>
  );
}
