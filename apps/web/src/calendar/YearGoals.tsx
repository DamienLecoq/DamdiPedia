import {
  goalTitles,
  skillsOfGoals,
  yearOfGoal,
  type GoalFields,
  type Space,
} from '@damdipedia/shared';
import { ArrowRight, ChevronDown, Ellipsis, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { useUserId } from '@/auth/auth-context';
import { LoadError, Loading, Problem, SpaceDot } from '@/components/common';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Checkbox, NativeSelect, Textarea } from '@/components/ui/form-controls';
import { useCreateGoals, useGoals, useSkillLinks, useSkills, useTrashEntry } from '@/data/queries';
import type { GoalSummary, SkillSummary } from '@/data/repo';
import { keepFields } from '@/entry/kept-edits';
import { KeptHere } from '@/entry/KeptHere';
import { dayDate, formatCalendarDay, formatOnDay } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { entriesText } from '@/texts/entries';
import { describeError } from '@/texts/errors';
import { goalsText } from '@/texts/skills';
import { keepGoalsDraft, readGoalsDraft } from './goals-draft';
import { GOALS_HASH, goalsOfYear, goalsToTakeUp } from './year-goals';

/** Changes some fields of a goal, kept on this device first, then sent (step 13). */
function keepGoal(userId: string, goal: GoalSummary, change: Partial<GoalFields>): void {
  // A field without a value is not there, as the base stores it.
  const stored = (fields: GoalFields) =>
    Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null));
  const { status, year, target_date } = goal;
  keepFields(
    userId,
    { id: goal.id, title: goal.title, fields: stored({ status, year, target_date }) },
    stored({ status, year, target_date, ...change }),
  );
}

/**
 * What the user would like to do in a year (spec 6.9): its goals, checked once reached, and a field
 * to add more. Each is an entry, opened by its title. A thread to follow, not a list of duties (P2):
 * no date asked, no count of what is left, and a year gone by only shows what it held.
 */
export function YearGoals({
  year,
  thisYear,
  reached,
  spaces,
}: {
  year: number;
  thisYear: number;
  /** The goals reached during the year, by id, with their day; empty until its days are read. */
  reached: ReadonlyMap<string, string>;
  spaces: Map<string, Space>;
}) {
  const goals = useGoals();
  const skills = useSkills();
  const links = useSkillLinks();
  const served = useMemo(
    () => skillsOfGoals(links.data ?? [], skills.data ?? []),
    [links.data, skills.data],
  );
  const trash = useTrashEntry();
  const [trashing, setTrashing] = useState<string | null>(null);

  // A link to them leads past the months, which come first on a narrow screen.
  const card = useRef<HTMLElement>(null);
  const wanted = useLocation().hash === GOALS_HASH && !goals.isPending;
  useEffect(() => {
    if (wanted) card.current?.scrollIntoView({ block: 'start' });
  }, [wanted]);

  const past = year < thisYear;
  const shown = goalsOfYear(goals.data ?? [], year, reached);
  const before = past ? [] : goalsToTakeUp(goals.data ?? [], year);
  const count = shown.filter((goal) => goal.status === 'reached').length;

  async function moveToTrash() {
    if (trashing === null) return;
    try {
      await trash.mutateAsync(trashing);
      setTrashing(null);
    } catch {
      // Shown in the dialog from the mutation state.
    }
  }

  let body;
  if (goals.isPending) {
    body = <Loading />;
  } else if (goals.isError) {
    body = <LoadError error={goals.error} onRetry={() => void goals.refetch()} />;
  } else {
    body = (
      <>
        {shown.length === 0 && <p className="text-muted-foreground">{goalsText.yearIntro}</p>}
        {shown.length > 0 && (
          <ul className="flex flex-col gap-1">
            {shown.map((goal) => (
              <GoalLine
                key={goal.id}
                goal={goal}
                year={year}
                next={past ? thisYear : year + 1}
                reachedOn={reached.get(goal.id) ?? null}
                spaces={spaces}
                skills={served.get(goal.id) ?? []}
                onTrash={() => {
                  trash.reset();
                  setTrashing(goal.id);
                }}
              />
            ))}
          </ul>
        )}
        <KeptHere edit={(edit) => shown.some((goal) => goal.id === edit.entryId)} />
        {!past && <AddGoals year={year} spaces={spaces} />}
        {before.length > 0 && <TakeUp goals={before} year={year} spaces={spaces} />}
      </>
    );
  }

  return (
    <section
      ref={card}
      id={GOALS_HASH.slice(1)}
      aria-labelledby="year-goals"
      className="flex scroll-mt-4 flex-col gap-5 rounded-2xl border-2 border-border bg-card p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 id="year-goals" className="text-[22px] leading-tight font-extrabold text-balance">
          {past ? goalsText.yearPast(year) : goalsText.yearTitle(year)}
        </h2>
        {count > 0 && (
          <p className="text-[15px] font-bold text-primary">{goalsText.reachedCount(count)}</p>
        )}
      </div>
      {body}
      <ConfirmDialog
        open={trashing !== null}
        onOpenChange={(open) => !open && setTrashing(null)}
        title={entriesText.trashConfirmTitle}
        body={entriesText.trashConfirmBody}
        confirmLabel={entriesText.trashConfirm}
        busy={trash.isPending}
        problem={trash.isError ? describeError(trash.error) : undefined}
        onConfirm={() => void moveToTrash()}
      />
    </section>
  );
}

function GoalLine({
  goal,
  year,
  next,
  reachedOn,
  spaces,
  skills,
  onTrash,
}: {
  goal: GoalSummary;
  /** The year shown. */
  year: number;
  /** The one it can be put off to. */
  next: number;
  /** The day it was reached, when it was during the year shown. */
  reachedOn: string | null;
  spaces: Map<string, Space>;
  /** The skills that serve it. */
  skills: readonly SkillSummary[];
  onTrash: () => void;
}) {
  const userId = useUserId();
  const title = goal.title.trim() || common.untitled;
  const own = yearOfGoal(goal);
  const done = goal.status === 'reached';

  /** Another year: the day it aimed at in this one goes with it. */
  function putOff() {
    const day = goal.target_date;
    keepGoal(userId, goal, {
      year: next,
      target_date: day?.startsWith(`${next}-`) ? day : null,
    });
  }

  return (
    <li className="flex items-start gap-2 rounded-lg hover:bg-secondary/60">
      {/* The whole corner checks it: a finger is wider than the box. */}
      <label className="flex shrink-0 p-2.5 pr-1">
        <Checkbox
          aria-label={goalsText.isReached(title)}
          checked={done}
          onChange={(event) =>
            keepGoal(userId, goal, { status: event.target.checked ? 'reached' : 'open' })
          }
        />
      </label>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-2">
        <Link
          to={`/fiches/${goal.id}`}
          className={cn(
            'font-bold break-words hover:underline',
            goal.status === 'abandoned' && 'text-muted-foreground',
          )}
        >
          {title}
        </Link>
        <Details>
          {done && (
            <span className="font-bold text-primary">
              {reachedOn
                ? goalsText.reachedOn(formatOnDay(dayDate(reachedOn).toISOString()))
                : goalsText.status.reached}
            </span>
          )}
          {goal.status === 'abandoned' && goalsText.status.abandoned}
          {own !== null && own !== year && goalsText.ofYear(own)}
          <SpaceNames goal={goal} spaces={spaces} />
          {goal.status === 'open' &&
            goal.target_date &&
            goalsText.target(formatCalendarDay(goal.target_date))}
          {skills.map(
            (skill) =>
              skill.items_total > 0 && (
                <span key={skill.id}>
                  {goalsText.skill(skill.title, skill.items_done, skill.items_total)}
                </span>
              ),
          )}
        </Details>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="size-10 shrink-0 px-0"
            aria-label={goalsText.menu(title)}
          >
            <Ellipsis aria-hidden="true" className="size-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {goal.status === 'open' && (
            <DropdownMenuItem onSelect={putOff}>
              <ArrowRight aria-hidden="true" />
              {goalsText.putOff(next)}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={onTrash}>
            <Trash2 aria-hidden="true" />
            {entriesText.trash}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

/** What is known of a goal, one thing after the other; nothing when nothing is. */
function Details({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground empty:hidden">
      {children}
    </div>
  );
}

function SpaceNames({ goal, spaces }: { goal: GoalSummary; spaces: Map<string, Space> }) {
  return goal.space_ids.flatMap((id) => {
    const space = spaces.get(id);
    return space
      ? [
          <span key={id} className="flex min-w-0 items-center gap-1.5">
            <SpaceDot color={space.color} size={8} />
            {space.name}
          </span>,
        ]
      : [];
  });
}

/**
 * One goal per line: « Entrée » adds, and the field stays there for the next one; a list pasted
 * from elsewhere makes as many goals.
 */
function AddGoals({ year, spaces }: { year: number; spaces: Map<string, Space> }) {
  const userId = useUserId();
  const create = useCreateGoals();
  const [text, setText] = useState(() => readGoalsDraft(userId, year));
  const [spaceId, setSpaceId] = useState('');
  // On their way: shown at once, so that the next one can be typed meanwhile.
  const [sending, setSending] = useState<string[][]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const titles = goalTitles(text);
  const choices = [...spaces.values()].filter((space) => space.archived_at === null);

  function write(next: string) {
    setText(next);
    keepGoalsDraft(userId, year, next);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (titles.length === 0) return;
    const typed = text;
    write('');
    setProblem(null);
    setSending((current) => [...current, titles]);
    try {
      await create.mutateAsync({ titles, year, spaceId: spaceId || null });
    } catch (error) {
      // Nothing was added: what was typed comes back, before what was typed since. In the draft
      // too, which is all there is to give it back to once another year is shown.
      const back = (since: string) =>
        [typed, since].filter((part) => part.trim() !== '').join('\n');
      setText(back);
      keepGoalsDraft(userId, year, back(readGoalsDraft(userId, year)));
      setProblem(describeError(error));
    }
    setSending((current) => current.filter((one) => one !== titles));
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
      {sending.length > 0 && (
        <ul className="-mt-3 flex flex-col gap-1 pl-10 opacity-60">
          {sending.flat().map((title, index) => (
            <li key={index} className="py-2 font-bold break-words">
              {title}
            </li>
          ))}
        </ul>
      )}
      <Textarea
        aria-label={goalsText.add(year)}
        rows={1}
        enterKeyHint="done"
        placeholder={goalsText.addPlaceholder}
        className="field-sizing-content max-h-60 min-h-[52px] resize-none"
        value={text}
        onChange={(event) => write(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
      />
      <div className="flex gap-2">
        {choices.length > 0 && (
          <NativeSelect
            aria-label={goalsText.addIn}
            className="min-w-0 flex-1"
            value={spaceId}
            onChange={(event) => setSpaceId(event.target.value)}
          >
            <option value="">{goalsText.noSpace}</option>
            {choices.map((space) => (
              <option key={space.id} value={space.id}>
                {space.name}
              </option>
            ))}
          </NativeSelect>
        )}
        <Button type="submit" variant="outline" className="shrink-0" disabled={titles.length === 0}>
          {titles.length > 1 ? goalsText.addMany(titles.length) : goalsText.addOne}
        </Button>
      </div>
      {problem && <Problem>{problem}</Problem>}
    </form>
  );
}

/** The open goals of no year, or of a year before, each put in this one in a click. */
function TakeUp({
  goals,
  year,
  spaces,
}: {
  goals: readonly GoalSummary[];
  year: number;
  spaces: Map<string, Space>;
}) {
  const userId = useUserId();
  const [open, setOpen] = useState(false);
  return (
    <div className="-mt-1 flex flex-col gap-2">
      <Button
        variant="ghost"
        size="sm"
        className="-ml-4 self-start"
        aria-expanded={open}
        aria-controls="goals-to-take-up"
        onClick={() => setOpen(!open)}
      >
        {goalsText.takeUp(goals.length)}
        <ChevronDown
          aria-hidden="true"
          className={cn('size-4 transition-transform', open && 'rotate-180')}
        />
      </Button>
      {open && (
        <ul id="goals-to-take-up" className="flex flex-col gap-1">
          {goals.map((goal) => {
            const title = goal.title.trim() || common.untitled;
            const from = yearOfGoal(goal);
            return (
              <li key={goal.id} className="flex items-start gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-2">
                  <Link to={`/fiches/${goal.id}`} className="font-bold break-words hover:underline">
                    {title}
                  </Link>
                  <Details>
                    {from === null ? goalsText.noYear : goalsText.ofYear(from)}
                    <SpaceNames goal={goal} spaces={spaces} />
                  </Details>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="size-10 shrink-0 px-0"
                  aria-label={goalsText.takeUpIn(title, year)}
                  title={goalsText.takeUpIn(title, year)}
                  // Its day, in another year, does not follow.
                  onClick={() => keepGoal(userId, goal, { year, target_date: null })}
                >
                  <Plus aria-hidden="true" className="size-5" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
