import { formatPoints, isRightReading, type TrainingResult } from '@damdipedia/shared';
import { Check, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { LineItem } from '@/components/LineItem';
import { LoadError, Loading, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Input } from '@/components/ui/input';
import {
  useAnswerTrainingItem,
  useFinishTraining,
  useOpenSkillItems,
  useReviewTraining,
  useSkills,
  useTraining,
} from '@/data/queries';
import type { Training, TrainingItem } from '@/data/repo';
import { localDay } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { SkillNextStep } from '@/skills/NextStep';
import { describeError } from '@/texts/errors';
import { trainingText } from '@/texts/training';
import { reviewLines, trainingMinutes } from './review';

/**
 * A training, full screen (spec 6.6, 7): one exercise at a time, corrected at once, then the
 * review. Nothing counts down and nothing is lost: an exercise answered is kept, and the training
 * waits where it was left.
 */
export function TrainingPage() {
  const { trainingId = '' } = useParams();
  const training = useTraining(trainingId);

  let body;
  if (training.isPending) body = <Loading />;
  else if (training.isError)
    body = <LoadError error={training.error} onRetry={() => void training.refetch()} />;
  else if (!training.data) body = <p className="text-muted-foreground">{trainingText.notFound}</p>;
  else if (training.data.deleted)
    body = <p className="text-muted-foreground">{trainingText.inTrash}</p>;
  else if (training.data.status === 'done') body = <Review training={training.data} />;
  else body = <Exercises key={training.data.id} training={training.data} />;

  return (
    <main
      aria-label={trainingText.screenLabel}
      className="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-8 px-6 py-6"
    >
      <TopBar training={training.data ?? null} />
      {body}
    </main>
  );
}

/** Where « Quitter » leads: the panel of the skill aimed at, in its space. */
function backTo(training: Training | null): string {
  const space = training?.space_ids[0];
  if (!space) return '/';
  const skill = training.target_ids[0];
  return skill ? `/espaces/${space}?competence=${skill}` : `/espaces/${space}`;
}

function TopBar({ training }: { training: Training | null }) {
  const answered = training?.items.filter((item) => item.result !== null).length ?? 0;
  const total = training?.items.length ?? 0;
  const running = training?.status === 'in_progress';
  return (
    <div className="flex items-center gap-4">
      <Link
        to={backTo(training)}
        aria-label={trainingText.quit}
        className={cn(buttonVariants({ variant: 'ghost', size: 'icon' }), 'shrink-0')}
      >
        <X aria-hidden="true" className="size-6" />
      </Link>
      {running && total > 0 && (
        <div
          role="progressbar"
          aria-label={trainingText.progress(Math.min(answered + 1, total), total)}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={answered}
          className="h-4 flex-1 overflow-hidden rounded-full bg-secondary"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${(100 * answered) / total}%` }}
          />
        </div>
      )}
    </div>
  );
}

interface Checked {
  itemId: string;
  answer: string;
  result: TrainingResult;
}

function Exercises({ training }: { training: Training }) {
  const [checked, setChecked] = useState<Checked | null>(null);
  const answer = useAnswerTrainingItem(training.id);
  const finish = useFinishTraining(training.id);
  const next = training.items.find((item) => item.result === null);
  const shown = checked ? training.items.find((item) => item.id === checked.itemId) : next;
  const position = shown ? training.items.indexOf(shown) + 1 : training.items.length;

  function save(item: TrainingItem, typed: string, result: TrainingResult) {
    setChecked({ itemId: item.id, answer: typed, result });
    answer.mutate({ itemId: item.id, answer: { text: typed }, result });
  }

  function seeReview() {
    finish.mutate({ date: localDay(), durationMin: trainingMinutes(training.created_at) });
  }

  if (!shown) {
    // Every exercise is answered: what is left is the review.
    return (
      <div className="flex flex-col items-start gap-4">
        {finish.isError && <Problem onRetry={seeReview}>{describeError(finish.error)}</Problem>}
        <Button onClick={seeReview} disabled={finish.isPending}>
          {finish.isPending ? trainingText.finishing : trainingText.seeReview}
        </Button>
      </div>
    );
  }

  const last =
    next === undefined ||
    (checked !== null &&
      !training.items.some((item) => item.result === null && item.id !== checked.itemId));

  return (
    <div className="flex flex-1 flex-col gap-8">
      <p className="text-[15px] font-extrabold text-muted-foreground">
        {trainingText.progress(position, training.items.length)}
      </p>
      {checked ? (
        <Correction
          item={shown}
          checked={checked}
          saving={answer.isPending}
          error={answer.isError ? answer.error : null}
          onRetry={() =>
            answer.mutate({
              itemId: checked.itemId,
              answer: { text: checked.answer },
              result: checked.result,
            })
          }
          last={last}
          finishing={finish.isPending}
          finishError={finish.isError ? finish.error : null}
          onNext={() => {
            if (last) seeReview();
            else setChecked(null);
          }}
        />
      ) : (
        <Question
          key={shown.id}
          item={shown}
          onAnswer={(typed) =>
            save(
              shown,
              typed,
              isRightReading(typed, shown.expected.answers ?? []) ? 'correct' : 'wrong',
            )
          }
          onSkip={() => save(shown, '', 'skipped')}
        />
      )}
    </div>
  );
}

function Prompt({ item }: { item: TrainingItem }) {
  const word = [...item.prompt.text].length > 1;
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-[22px] font-extrabold">
        {word ? trainingText.readWordPrompt : trainingText.readPrompt}
      </h1>
      <p
        lang="ja"
        className="self-center rounded-3xl border-2 border-border bg-card px-12 py-8 font-jp text-[72px] leading-none font-bold"
      >
        {item.prompt.text}
      </p>
    </div>
  );
}

function Question({
  item,
  onAnswer,
  onSkip,
}: {
  item: TrainingItem;
  onAnswer: (answer: string) => void;
  onSkip: () => void;
}) {
  const [typed, setTyped] = useState('');
  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (typed.trim() !== '') onAnswer(typed.trim());
      }}
    >
      <Prompt item={item} />
      <div className="flex flex-col gap-2">
        <label htmlFor="training-answer" className="font-extrabold">
          {trainingText.answerLabel}
        </label>
        <Input
          id="training-answer"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus
          className="text-lg"
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="ghost" onClick={onSkip}>
          {trainingText.skip}
        </Button>
        <Button type="submit" disabled={typed.trim() === ''}>
          {trainingText.check}
        </Button>
      </div>
    </form>
  );
}

function Correction({
  item,
  checked,
  saving,
  error,
  onRetry,
  last,
  finishing,
  finishError,
  onNext,
}: {
  item: TrainingItem;
  checked: Checked;
  saving: boolean;
  error: unknown;
  onRetry: () => void;
  last: boolean;
  finishing: boolean;
  finishError: unknown;
  onNext: () => void;
}) {
  const nextRef = useRef<HTMLButtonElement>(null);
  const main = item.expected.answers?.[0] ?? '';
  const right = checked.result === 'correct';
  let message: string = trainingText.skipped(main);
  if (right) {
    const typed = checked.answer.trim().toLowerCase();
    message = typed === main ? trainingText.right : trainingText.rightOther(main);
  } else if (checked.result === 'wrong') message = trainingText.wrong(main);

  useEffect(() => {
    if (!saving) nextRef.current?.focus();
  }, [saving]);

  return (
    <div className="flex flex-col gap-6">
      <Prompt item={item} />
      <div
        role="status"
        className={cn(
          'flex items-start gap-3 rounded-2xl border-2 p-5',
          right
            ? 'border-primary bg-accent text-accent-foreground'
            : 'border-destructive-border bg-destructive-surface text-destructive',
        )}
      >
        {right ? (
          <Check aria-hidden="true" className="mt-0.5 size-6 shrink-0" />
        ) : (
          <X aria-hidden="true" className="mt-0.5 size-6 shrink-0" />
        )}
        <div className="flex flex-col gap-1">
          <p className="text-lg font-extrabold">{message}</p>
          {checked.result === 'wrong' && (
            <p className="text-foreground">{trainingText.yourAnswer(checked.answer)}</p>
          )}
        </div>
      </div>
      {error !== null && <Problem onRetry={onRetry}>{describeError(error)}</Problem>}
      {finishError !== null && <Problem>{describeError(finishError)}</Problem>}
      <Button
        ref={nextRef}
        className="self-end"
        disabled={saving || error !== null || finishing}
        onClick={onNext}
      >
        {last ? (finishing ? trainingText.finishing : trainingText.seeReview) : trainingText.next}
      </Button>
    </div>
  );
}

/** The review (spec 6.6, point 6): the score, what to keep, then one idea for what comes next. */
function Review({ training }: { training: Training }) {
  const skills = useSkills();
  const open = useOpenSkillItems();
  const review = useReviewTraining(training.id);
  const navigate = useNavigate();
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(new Set());
  const results = training.items.map((item) => item.result);
  const skill = skills.data?.find((candidate) => training.target_ids.includes(candidate.id));
  const space = training.space_ids[0];

  const ready = skills.data !== undefined && open.data !== undefined;
  const lines = ready ? reviewLines(training, skills.data, open.data) : [];
  const kept = lines.filter((line) => !unchecked.has(line.key));

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="training-review" className="flex flex-col gap-2">
        <h1 id="training-review" className="text-[15px] font-extrabold text-muted-foreground">
          {trainingText.reviewTitle} · {training.title}
        </h1>
        <p className="text-[44px] leading-tight font-extrabold">
          {trainingText.score(formatPoints(results), results.length)}
        </p>
        <p className="text-muted-foreground">
          {trainingText.scoreDetail(training.score ?? 0)} {trainingText.sessionCreated}
        </p>
      </section>

      {!training.reviewed && !ready && <Loading />}
      {!training.reviewed && ready && (
        <section aria-labelledby="training-keep" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="training-keep" className="text-lg font-extrabold">
              {trainingText.proposals}
            </h2>
            {lines.length > 0 ? (
              <p className="text-muted-foreground">{trainingText.proposalsIntro}</p>
            ) : (
              <p className="text-muted-foreground">{trainingText.nothingToKeep}</p>
            )}
          </div>
          {lines.length > 0 && (
            <ul className="flex flex-col gap-3">
              {lines.map((line) => (
                <LineItem
                  key={line.key}
                  id={`keep-${line.key}`}
                  label={
                    line.kind === 'evidence'
                      ? trainingText.evidence(line.label)
                      : trainingText.check_item(line.label)
                  }
                  detail={
                    line.kind === 'evidence'
                      ? trainingText.evidenceDetail
                      : trainingText.check_itemDetail
                  }
                  checked={!unchecked.has(line.key)}
                  onCheckedChange={(checked) =>
                    setUnchecked((current) => {
                      const nextSet = new Set(current);
                      if (checked) nextSet.delete(line.key);
                      else nextSet.add(line.key);
                      return nextSet;
                    })
                  }
                  open={false}
                  onOpenChange={() => undefined}
                />
              ))}
            </ul>
          )}
          {review.isError && <Problem>{describeError(review.error)}</Problem>}
          <Button
            className="self-end"
            disabled={review.isPending}
            onClick={() =>
              review.mutate({
                skillIds: kept.filter((line) => line.kind === 'evidence').map((line) => line.id),
                itemIds: kept.filter((line) => line.kind === 'check_item').map((line) => line.id),
              })
            }
          >
            {review.isPending
              ? trainingText.keeping
              : kept.length > 0
                ? trainingText.keep
                : trainingText.keepNone}
          </Button>
        </section>
      )}

      {training.reviewed && (
        <>
          {review.isSuccess && (
            <p role="status" className="text-lg font-extrabold">
              {trainingText.kept}
            </p>
          )}
          {skill && space && <SkillNextStep skillId={skill.id} spaceId={space} />}
          <div className="flex flex-wrap gap-2">
            {space && (
              <Button variant="outline" onClick={() => void navigate(backTo(training))}>
                {trainingText.backToSpace}
              </Button>
            )}
            {training.session_id && (
              <Link
                to={`/fiches/${training.session_id}`}
                className={buttonVariants({ variant: 'ghost' })}
              >
                {trainingText.openSession}
              </Link>
            )}
          </div>
        </>
      )}

      <Exercised items={training.items} />
    </div>
  );
}

/** The exercises and how each went, folded under the rest. */
function Exercised({ items }: { items: TrainingItem[] }) {
  return (
    <details className="rounded-2xl border-2 border-border bg-card">
      <summary className="flex min-h-14 cursor-pointer items-center px-5 font-extrabold">
        {trainingText.exercises}
      </summary>
      <ul className="flex flex-col gap-2 px-5 pb-5">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span lang="ja" className="min-w-12 font-jp text-2xl font-bold">
              {item.prompt.text}
            </span>
            <span className="text-muted-foreground">{item.expected.answers?.[0] ?? ''}</span>
            <span
              className={cn(
                'font-extrabold',
                item.result === 'correct' ? 'text-accent-foreground' : 'text-destructive',
              )}
            >
              {item.result ? trainingText.results[item.result] : ''}
            </span>
            {item.result === 'wrong' && item.answer && (
              <span className="text-muted-foreground">
                {trainingText.yourAnswer(item.answer.text)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
