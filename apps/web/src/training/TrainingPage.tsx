import { formatPoints, isAiCorrected } from '@damdipedia/shared';
import { X } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { LineItem } from '@/components/LineItem';
import { LoadError, Loading, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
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
import { leaveOnClick, useLeave } from '@/lib/way-back';
import { SkillNextStep } from '@/skills/NextStep';
import { describeError } from '@/texts/errors';
import { trainingText } from '@/texts/training';
import { CorrectionStep } from './CorrectionStep';
import {
  Correction,
  GeneralBadge,
  OpenCorrection,
  Question,
  type Answer,
  type Checked,
} from './exercises';
import {
  expectedText,
  isSelfAssessed,
  reviewLines,
  trainingMinutes,
  waitingAnswers,
} from './review';

/**
 * A training, full screen (spec 6.6, 7): one exercise at a time, corrected at once (the open ones
 * by the AI, all together at the end), then the review. Nothing counts down and nothing is lost: an
 * exercise answered is kept, and the training waits where it was left.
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

/**
 * Where « Quitter » leads: the panel of the skill aimed at, in its space, or the entry aimed at
 * (a lesson, a song…); the space while the skills are not read yet.
 */
function backTo(
  training: Training | null,
  skills: ReadonlyArray<{ id: string }> | undefined,
): string {
  const space = training?.space_ids[0];
  if (!space) return '/';
  const target = training.target_ids[0];
  if (!target || skills === undefined) return `/espaces/${space}`;
  return skills.some((skill) => skill.id === target)
    ? `/espaces/${space}?competence=${target}`
    : `/fiches/${target}`;
}

function TopBar({ training }: { training: Training | null }) {
  const skills = useSkills();
  const leave = useLeave();
  const to = backTo(training, skills.data);
  const answered =
    training?.items.filter((item) => item.result !== null || item.answer !== null).length ?? 0;
  const total = training?.items.length ?? 0;
  const running = training?.status === 'in_progress';
  return (
    <div className="flex items-center gap-4">
      <Link
        to={to}
        onClick={(event) => leaveOnClick(event, () => leave(to))}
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

function Exercises({ training }: { training: Training }) {
  const [checked, setChecked] = useState<Checked | null>(null);
  /** Said once an open answer is kept for the AI. */
  const [notice, setNotice] = useState<string | null>(null);
  const answer = useAnswerTrainingItem(training.id);
  const finish = useFinishTraining(training.id);
  // An answer waiting for the AI is done with, here.
  const next = training.items.find((item) => item.result === null && item.answer === null);
  const shown = checked ? training.items.find((item) => item.id === checked.itemId) : next;
  const position = shown ? training.items.indexOf(shown) + 1 : training.items.length;

  function save(item: TrainingItem, given: Answer) {
    if (given.result === null) {
      setNotice(given.answer.paper ? trainingText.paperKept : trainingText.keptForLater);
      answer.mutate({ itemId: item.id, answer: given.answer, result: null, fileId: null });
      return;
    }
    setNotice(null);
    setChecked({ itemId: item.id, ...given, result: given.result });
    answer.mutate({
      itemId: item.id,
      answer: given.answer,
      result: given.result,
      fileId: given.fileId,
    });
  }

  function seeReview() {
    finish.mutate({ date: localDay(), durationMin: trainingMinutes(training.created_at) });
  }

  if (!shown) {
    // Every exercise is answered: the AI corrects those waiting for it, then comes the review.
    if (waitingAnswers(training).length > 0) return <CorrectionStep training={training} />;
    const corrected = training.items.filter(
      (item) =>
        isAiCorrected(item.kind) &&
        item.answer !== null &&
        (item.result !== 'skipped' || item.feedback !== null),
    );
    return (
      <div className="flex flex-col gap-6">
        {corrected.length > 0 && (
          <section aria-labelledby="training-correction" className="flex flex-col gap-4">
            <h1 id="training-correction" className="text-[22px] font-extrabold">
              {trainingText.correctionTitle}
            </h1>
            <ul className="flex flex-col gap-4">
              {corrected.map((item) => (
                <OpenCorrection key={item.id} item={item} />
              ))}
            </ul>
          </section>
        )}
        {finish.isError && <Problem onRetry={seeReview}>{describeError(finish.error)}</Problem>}
        <Button
          className={corrected.length > 0 ? 'self-end' : 'self-start'}
          onClick={seeReview}
          disabled={finish.isPending}
        >
          {finish.isPending ? trainingText.finishing : trainingText.seeReview}
        </Button>
      </div>
    );
  }

  // Last when nothing is left after it, not even an answer waiting for the AI.
  const last =
    checked !== null &&
    !training.items.some((item) => item.result === null && item.id !== checked.itemId);

  return (
    <div className="flex flex-1 flex-col gap-8">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-[15px] font-extrabold text-muted-foreground">
          {trainingText.progress(position, training.items.length)}
        </p>
        {/* The exercise that has its own label says it once. */}
        {training.knowledge === 'base_general' && shown.prompt.general !== true && (
          <GeneralBadge title={trainingText.generalHint} />
        )}
      </div>
      {notice && !checked && (
        <p role="status" className="text-muted-foreground">
          {notice}
        </p>
      )}
      {answer.isError && !checked && <Problem>{describeError(answer.error)}</Problem>}
      {checked ? (
        <Correction
          item={shown}
          checked={checked}
          saving={answer.isPending}
          error={answer.isError ? answer.error : null}
          onRetry={() =>
            answer.mutate({
              itemId: checked.itemId,
              answer: checked.answer,
              result: checked.result,
              fileId: checked.fileId,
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
          trainingId={training.id}
          onAnswer={(given) => save(shown, given)}
          onSkip={() =>
            save(shown, { answer: { text: '' }, result: 'skipped', fileId: null, fileName: null })
          }
        />
      )}
    </div>
  );
}

/** The review (spec 6.6, point 6): the score, what to keep, then one idea for what comes next. */
function Review({ training }: { training: Training }) {
  const skills = useSkills();
  const open = useOpenSkillItems();
  const review = useReviewTraining(training.id);
  const leave = useLeave();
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
              <Button variant="outline" onClick={() => leave(backTo(training, skills.data))}>
                {skill || training.target_ids.length === 0
                  ? trainingText.backToSpace
                  : trainingText.backToEntry}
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
      <ul className="flex flex-col gap-3 px-5 pb-5">
        {items.map((item) => {
          const reading = item.kind === 'recognition';
          const result =
            item.result === null
              ? ''
              : isSelfAssessed(item) && item.result !== 'skipped'
                ? trainingText.selfResult[item.result]
                : trainingText.results[item.result];
          return (
            <li key={item.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span
                lang={reading ? 'ja' : undefined}
                className={cn(
                  reading ? 'min-w-12 font-jp text-2xl font-bold' : 'basis-full font-bold',
                )}
              >
                {item.prompt.text}
              </span>
              {item.kind !== 'practical' && (
                <span className="text-muted-foreground">{expectedText(item)}</span>
              )}
              <span
                className={cn(
                  'font-extrabold',
                  item.result === 'correct' ? 'text-accent-foreground' : 'text-destructive',
                )}
              >
                {result}
              </span>
              {item.result === 'wrong' && item.answer?.text && !isSelfAssessed(item) && (
                <span className="text-muted-foreground">
                  {item.kind === 'mcq'
                    ? trainingText.yourChoice(item.answer.text)
                    : trainingText.yourAnswer(item.answer.text)}
                </span>
              )}
              {isAiCorrected(item.kind) && item.answer?.read && (
                <span className="basis-full text-muted-foreground">
                  {trainingText.readOnPhoto(item.answer.read)}
                </span>
              )}
              {isAiCorrected(item.kind) && item.feedback && (
                <span className="basis-full">{item.feedback}</span>
              )}
              {item.kind === 'practical' && item.answer?.text && (
                <span className="basis-full text-muted-foreground">{item.answer.text}</span>
              )}
              {item.answer?.link && (
                <a
                  href={item.answer.link}
                  target="_blank"
                  rel="noreferrer"
                  className="basis-full font-bold break-all text-info underline underline-offset-4"
                >
                  {item.answer.link}
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
