import type { CoachPathStep } from '@damdipedia/shared';
import { NotebookPen, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Loading, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/form-controls';
import { useCoachPath, useCopyPathToNotes, useKeepPath, useSkillItems } from '@/data/queries';
import type { SkillItem, SkillSummary } from '@/data/repo';
import { ApiError } from '@/lib/api';
import { formatCalendarDay, localDay } from '@/lib/dates';
import { coachText } from '@/texts/coach';
import { common } from '@/texts/common';
import { describeError } from '@/texts/errors';
import { savedPath, savePath, type SavedPath } from './coach-path';

/**
 * « Proposer un parcours » (spec 6.4, role Coach, mode base_general): the AI proposes steps for
 * the skill, from the base and from what it knows, each step from general knowledge labelled. The
 * user keeps the new things to know they want, and the order of the path if they like it.
 */
export function CoachPath({ skill }: { skill: SkillSummary }) {
  const [open, setOpen] = useState(false);
  const title = skill.title.trim() || common.untitled;
  return (
    <div className="flex flex-col gap-2">
      <Button variant="outline" className="self-start" onClick={() => setOpen(true)}>
        <Sparkles aria-hidden="true" className="size-[18px]" />
        {coachText.open}
      </Button>
      <p className="text-[15px] text-muted-foreground">{coachText.openHint}</p>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          {/* Mounted while open: each opening reads the last path again. */}
          {open && <PathBody skillId={skill.id} title={title} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The sentence for an error of the AI (its own words) or of the base. */
function coachError(error: unknown): string {
  return error instanceof ApiError ? error.message : describeError(error);
}

function PathBody({
  skillId,
  title,
  onDone,
}: {
  skillId: string;
  title: string;
  onDone: () => void;
}) {
  const coach = useCoachPath();
  const items = useSkillItems(skillId);
  const [saved, setSaved] = useState<SavedPath | null>(() => savedPath(skillId));
  const asked = useRef(false);

  const keep = (next: SavedPath) => {
    savePath(skillId, next);
    setSaved(next);
  };
  const ask = () => coach.mutate(skillId, { onSuccess: (path) => keep({ day: localDay(), path }) });

  // The first time, the path is asked at once; afterwards the last one shows first.
  useEffect(() => {
    if (asked.current || savedPath(skillId) !== null) return;
    asked.current = true;
    ask();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once, on opening.
  }, []);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{coachText.title(title)}</DialogTitle>
        <DialogDescription>
          <span className="font-bold text-foreground">{coachText.mode}</span> · {coachText.modeHint}
        </DialogDescription>
      </DialogHeader>
      {coach.isPending ? (
        <div role="status" className="flex flex-col gap-3">
          <Loading />
          <p className="text-muted-foreground">{coachText.thinking}</p>
        </div>
      ) : (
        <>
          {coach.isError && <Problem onRetry={ask}>{coachError(coach.error)}</Problem>}
          {saved && (
            <PathView
              // A new path starts with its own choices.
              key={`${saved.day}-${saved.path.intro}`}
              skillId={skillId}
              saved={saved}
              items={items.data ?? []}
              onKept={(next) => {
                keep(next);
                onDone();
              }}
              onAgain={ask}
            />
          )}
        </>
      )}
    </>
  );
}

function PathView({
  skillId,
  saved,
  items,
  onKept,
  onAgain,
}: {
  skillId: string;
  saved: SavedPath;
  items: SkillItem[];
  onKept: (next: SavedPath) => void;
  onAgain: () => void;
}) {
  const { steps } = saved.path;
  const [add, setAdd] = useState(
    () => new Set(steps.flatMap((step, index) => (step.item_id === null ? [index] : []))),
  );
  const [reorder, setReorder] = useState(true);
  const keepPath = useKeepPath(skillId);
  const copy = useCopyPathToNotes(skillId);
  const byId = new Map(items.map((item) => [item.id, item]));
  const canReorder = steps.length >= 2;
  const nothing = add.size === 0 && !(reorder && canReorder);

  const toggle = (index: number, on: boolean) =>
    setAdd((before) => {
      const next = new Set(before);
      if (on) next.add(index);
      else next.delete(index);
      return next;
    });

  const submit = () =>
    keepPath.mutate(
      { steps, add, reorder: reorder && canReorder },
      {
        onSuccess: (ids) =>
          onKept({
            ...saved,
            path: {
              ...saved.path,
              steps: steps.map((step, index): CoachPathStep => ({
                ...step,
                item_id: ids[index] ?? step.item_id,
              })),
            },
          }),
      },
    );

  return (
    <>
      <div className="flex flex-col gap-1">
        {saved.path.intro !== '' && <p>{saved.path.intro}</p>}
        <p className="text-[15px] text-muted-foreground">
          {coachText.proposedOn(formatCalendarDay(saved.day))}
        </p>
      </div>
      <ol className="flex flex-col gap-3">
        {steps.map((step, index) => {
          const item = step.item_id === null ? undefined : byId.get(step.item_id);
          const id = `coach-step-${index}`;
          return (
            <li
              key={`${index}-${step.label}`}
              className="flex gap-3 rounded-xl border-2 border-border p-4"
            >
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary font-extrabold"
              >
                {index + 1}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <p className="font-extrabold break-words">{step.label}</p>
                {step.advice !== '' && (
                  <p className="text-[15px] text-muted-foreground">{step.advice}</p>
                )}
                <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
                  {step.general && (
                    <span className="rounded-full bg-secondary px-3 py-1">{coachText.general}</span>
                  )}
                  {item && (
                    <span className="rounded-full border-2 border-border px-3 py-0.5 text-muted-foreground">
                      {item.done ? coachText.alreadyDone : coachText.inItems}
                    </span>
                  )}
                </div>
                {step.item_id === null && (
                  <div className="flex items-center gap-3">
                    <Checkbox
                      id={id}
                      checked={add.has(index)}
                      aria-label={coachText.addItem(step.label)}
                      onChange={(event) => toggle(index, event.target.checked)}
                    />
                    <label htmlFor={id} aria-hidden="true" className="font-bold">
                      {coachText.addShort}
                    </label>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {canReorder && (
        <div className="flex items-center gap-3">
          <Checkbox
            id="coach-reorder"
            className="size-6"
            checked={reorder}
            onChange={(event) => setReorder(event.target.checked)}
          />
          <label htmlFor="coach-reorder" className="font-bold">
            {coachText.reorder}
          </label>
        </div>
      )}
      <div className="flex flex-col items-start gap-2">
        <Button
          variant="ghost"
          size="sm"
          disabled={copy.isPending || copy.isSuccess}
          onClick={() =>
            copy.mutate({ saved, day: formatCalendarDay(saved.day), label: coachText.general })
          }
        >
          <NotebookPen aria-hidden="true" className="size-[18px]" />
          {copy.isPending ? coachText.copying : coachText.copy}
        </Button>
        {copy.isSuccess && (
          <p role="status" className="text-[15px] text-muted-foreground">
            {coachText.copied}{' '}
            <Link
              to={`/fiches/${skillId}`}
              className="font-bold text-info underline underline-offset-4 hover:text-[#b8d8ff]"
            >
              {coachText.openNotes}
            </Link>
          </p>
        )}
        {copy.isError && <Problem>{describeError(copy.error)}</Problem>}
      </div>
      {nothing && <p className="text-muted-foreground">{coachText.nothingToKeep}</p>}
      {keepPath.isError && <Problem>{describeError(keepPath.error)}</Problem>}
      <DialogFooter>
        <Button variant="outline" onClick={onAgain} disabled={keepPath.isPending}>
          {coachText.again}
        </Button>
        <Button onClick={submit} disabled={nothing || keepPath.isPending}>
          {keepPath.isPending ? coachText.keeping : coachText.keep}
        </Button>
      </DialogFooter>
    </>
  );
}
