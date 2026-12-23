import {
  isAiCorrected,
  isRightReading,
  type SelfAssessment,
  type TrainingCitation,
  type TrainingResult,
} from '@damdipedia/shared';
import { BookOpen, Brain, Check, ImagePlus, NotebookPen, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useAddFile } from '@/data/queries';
import type { TrainingAnswer, TrainingItem } from '@/data/repo';
import { cn } from '@/lib/utils';
import { describeError } from '@/texts/errors';
import { trainingText } from '@/texts/training';
import { expectedLabel, expectedText, isSelfAssessed } from './review';

/**
 * The exercises of a training, one kind at a time (spec 6.6, point 4): the reading of kana and the
 * multiple choice questions, corrected at once without the AI; the flashcards and the practical
 * challenges, which the person assesses (Réussi, Presque, Pas encore); the open exercises, typed or
 * written on paper, kept for the AI to correct at the end (spec 8.10).
 */

/** An answer given, as the correction shows it until « Continuer ». */
export interface Checked {
  itemId: string;
  answer: TrainingAnswer;
  result: TrainingResult;
  fileId: string | null;
  /** The name of the screenshot joined to a challenge. */
  fileName: string | null;
}

/** An answer given: without a result, it waits for the AI. */
export type Answer = Omit<Checked, 'itemId' | 'result'> & { result: TrainingResult | null };

/** What comes from general knowledge (spec 8.3): labelled. */
export function GeneralBadge({ title }: { title?: string }) {
  return (
    <span
      title={title}
      className="inline-flex items-center gap-1.5 self-start rounded-full border-2 border-border-strong px-3 py-1 text-[13px] font-extrabold text-sidebar-foreground"
    >
      <Brain aria-hidden="true" className="size-4" />
      {trainingText.general}
    </span>
  );
}

function citationHref(citation: TrainingCitation): string {
  const base = `/fiches/${citation.entry_id}`;
  if (citation.file_id) {
    return `${base}?fichier=${citation.file_id}${citation.page ? `&page=${citation.page}` : ''}`;
  }
  return base;
}

/** Where an exercise comes from in the base (spec 8.10): each place a link. */
export function Citations({ citations }: { citations: TrainingCitation[] }) {
  if (citations.length === 0) return null;
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-muted-foreground">
      <BookOpen aria-hidden="true" className="size-4 shrink-0 self-center" />
      <span>{trainingText.seenIn}</span>
      {citations.map((citation, index) => (
        <span
          key={`${citation.entry_id}-${citation.file_id ?? ''}-${citation.page ?? ''}-${citation.start_s ?? ''}`}
        >
          <Link
            to={citationHref(citation)}
            className="font-bold text-info underline underline-offset-4 hover:text-[#b8d8ff]"
          >
            « {citation.label} »
          </Link>
          {index < citations.length - 1 ? ',' : ''}
        </span>
      ))}
    </p>
  );
}

// The question --------------------------------------------------------------------------------

function promptTitle(item: TrainingItem): string {
  switch (item.kind) {
    case 'recognition':
      return [...item.prompt.text].length > 1
        ? trainingText.readWordPrompt
        : trainingText.readPrompt;
    case 'mcq':
      return trainingText.mcqPrompt;
    case 'flashcard':
      return trainingText.flashcardPrompt;
    case 'practical':
      return trainingText.challengePrompt;
    default:
      return isAiCorrected(item.kind)
        ? trainingText.openPrompts[item.kind]
        : trainingText.challengePrompt;
  }
}

/** What the exercise asks: a kana shown large, or a question, a card, a challenge. */
export function Prompt({ item }: { item: TrainingItem }) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[22px] font-extrabold">{promptTitle(item)}</h1>
      {typeof item.prompt.label === 'string' && item.prompt.label !== '' && (
        <p className="-mt-2 text-[13px] font-extrabold text-muted-foreground uppercase">
          {item.prompt.label}
        </p>
      )}
      {item.prompt.general === true && <GeneralBadge />}
      {item.kind === 'recognition' ? (
        <p
          lang="ja"
          className="self-center rounded-3xl border-2 border-border bg-card px-12 py-8 font-jp text-[72px] leading-none font-bold"
        >
          {item.prompt.text}
        </p>
      ) : (
        <p
          className={cn(
            'rounded-3xl border-2 border-border bg-card px-6 py-5 font-bold break-words whitespace-pre-line',
            item.kind === 'flashcard' ? 'text-center text-[28px]' : 'text-xl',
          )}
        >
          {item.prompt.text}
        </p>
      )}
    </div>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3">{children}</div>;
}

/** The reading of a kana, typed in romaji. */
function ReadingQuestion({
  item,
  onAnswer,
  onSkip,
}: {
  item: TrainingItem;
  onAnswer: (answer: Answer) => void;
  onSkip: () => void;
}) {
  const [typed, setTyped] = useState('');
  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        const text = typed.trim();
        if (text === '') return;
        onAnswer({
          answer: { text },
          result: isRightReading(text, item.expected.answers ?? []) ? 'correct' : 'wrong',
          fileId: null,
          fileName: null,
        });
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
      <Actions>
        <Button type="button" variant="ghost" onClick={onSkip}>
          {trainingText.skip}
        </Button>
        <Button type="submit" disabled={typed.trim() === ''}>
          {trainingText.check}
        </Button>
      </Actions>
    </form>
  );
}

/** A multiple choice question: one choice, checked against the right one. */
function ChoiceQuestion({
  item,
  onAnswer,
  onSkip,
}: {
  item: TrainingItem;
  onAnswer: (answer: Answer) => void;
  onSkip: () => void;
}) {
  const [choice, setChoice] = useState<number | null>(null);
  const choices = item.prompt.choices ?? [];
  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (choice === null) return;
        onAnswer({
          answer: { text: choices[choice] ?? '', choice },
          result: choice === item.expected.choice ? 'correct' : 'wrong',
          fileId: null,
          fileName: null,
        });
      }}
    >
      <Prompt item={item} />
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">{trainingText.choices}</legend>
        {choices.map((text, index) => (
          <label
            key={`${index}-${text}`}
            className={cn(
              'flex min-h-14 cursor-pointer items-center rounded-2xl border-2 px-5 py-3 text-lg font-bold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
              choice === index
                ? 'border-primary bg-accent text-accent-foreground'
                : 'border-border-strong hover:bg-secondary',
            )}
          >
            <input
              type="radio"
              name="training-choice"
              value={index}
              checked={choice === index}
              onChange={() => setChoice(index)}
              className="sr-only"
            />
            {text}
          </label>
        ))}
      </fieldset>
      <Actions>
        <Button type="button" variant="ghost" onClick={onSkip}>
          {trainingText.skip}
        </Button>
        <Button type="submit" disabled={choice === null}>
          {trainingText.check}
        </Button>
      </Actions>
    </form>
  );
}

/** Three buttons: how it went, as the person says it. */
export function SelfAssessButtons({
  legend,
  labels,
  disabled,
  onChoose,
}: {
  legend: string;
  labels: Record<SelfAssessment, string>;
  disabled?: boolean;
  onChoose: (result: SelfAssessment) => void;
}) {
  return (
    <div role="group" aria-label={legend} className="flex flex-col gap-3">
      <p className="font-extrabold">{legend}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={disabled} onClick={() => onChoose('correct')}>
          {labels.correct}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={() => onChoose('partial')}
        >
          {labels.partial}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={() => onChoose('wrong')}
        >
          {labels.wrong}
        </Button>
      </div>
    </div>
  );
}

/** A flashcard: the front, then the back, then « Je savais », « Presque » or « Pas encore ». */
function CardQuestion({
  item,
  onAnswer,
  onSkip,
}: {
  item: TrainingItem;
  onAnswer: (answer: Answer) => void;
  onSkip: () => void;
}) {
  const [turned, setTurned] = useState(false);
  return (
    <div className="flex flex-col gap-6">
      <Prompt item={item} />
      {turned ? (
        <>
          <Back item={item} />
          <SelfAssessButtons
            legend={trainingText.selfAssess}
            labels={{
              correct: trainingText.knew,
              partial: trainingText.almost,
              wrong: trainingText.didNotKnow,
            }}
            onChoose={(result) =>
              onAnswer({ answer: { text: '' }, result, fileId: null, fileName: null })
            }
          />
        </>
      ) : (
        <Actions>
          <Button type="button" variant="ghost" onClick={onSkip}>
            {trainingText.skip}
          </Button>
          <Button type="button" autoFocus onClick={() => setTurned(true)}>
            {trainingText.showBack}
          </Button>
        </Actions>
      )}
    </div>
  );
}

/** The back of a card, with why. */
function Back({ item }: { item: TrainingItem }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl border-2 border-primary bg-accent p-5 text-accent-foreground">
      <p className="text-[13px] font-extrabold uppercase">{trainingText.back}</p>
      <p className="text-xl font-extrabold break-words">{item.expected.answer}</p>
      {item.expected.explanation && <p className="text-foreground">{item.expected.explanation}</p>}
    </div>
  );
}

/**
 * A practical challenge (spec 6.6, annex A7): what success looks like and a tip, then how it went,
 * with a note, a link or a screenshot if the person wants.
 */
function ChallengeQuestion({
  item,
  trainingId,
  onAnswer,
  onSkip,
}: {
  item: TrainingItem;
  trainingId: string;
  onAnswer: (answer: Answer) => void;
  onSkip: () => void;
}) {
  const [note, setNote] = useState('');
  const [link, setLink] = useState('');
  const [shot, setShot] = useState<File | null>(null);
  const addFile = useAddFile();
  const picker = useRef<HTMLInputElement>(null);

  async function choose(result: SelfAssessment) {
    let fileId: string | null = null;
    if (shot) {
      try {
        fileId = (await addFile.mutateAsync({ entryId: trainingId, file: shot })).id;
      } catch {
        return; // Shown below.
      }
    }
    onAnswer({
      answer: { text: note.trim(), ...(link.trim() && { link: link.trim() }) },
      result,
      fileId,
      fileName: shot?.name ?? null,
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Prompt item={item} />
      {(item.expected.answer || item.expected.explanation) && (
        <div className="flex flex-col gap-1 rounded-2xl border-2 border-border p-5">
          {item.expected.answer && (
            <p>
              <span className="font-extrabold">{trainingText.successLooksLike} : </span>
              {item.expected.answer}
            </p>
          )}
          {item.expected.explanation && (
            <p className="text-muted-foreground">{item.expected.explanation}</p>
          )}
        </div>
      )}
      <Citations citations={item.citations} />
      <div className="flex flex-col gap-2">
        <label htmlFor="challenge-note" className="font-extrabold">
          {trainingText.challengeNote}
        </label>
        <Textarea
          id="challenge-note"
          rows={2}
          maxLength={2000}
          placeholder={trainingText.challengeNotePlaceholder}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="challenge-link" className="font-extrabold">
          {trainingText.challengeLink}
        </label>
        <Input
          id="challenge-link"
          type="url"
          inputMode="url"
          maxLength={2000}
          value={link}
          onChange={(event) => setLink(event.target.value)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={picker}
          type="file"
          accept="image/*"
          aria-label={trainingText.challengeShot}
          className="sr-only"
          onChange={(event) => {
            setShot(event.target.files?.[0] ?? null);
            event.target.value = '';
          }}
        />
        {shot ? (
          <>
            <span className="text-muted-foreground">{trainingText.shotAdded(shot.name)}</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => setShot(null)}>
              {trainingText.removeShot}
            </Button>
          </>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={() => picker.current?.click()}>
            <ImagePlus aria-hidden="true" />
            {trainingText.addShot}
          </Button>
        )}
      </div>
      {addFile.isError && <Problem>{describeError(addFile.error)}</Problem>}
      <SelfAssessButtons
        legend={trainingText.howDidItGo}
        labels={trainingText.selfResult}
        disabled={addFile.isPending}
        onChoose={(result) => void choose(result)}
      />
      <Button type="button" variant="ghost" className="self-start" onClick={onSkip}>
        {trainingText.skip}
      </Button>
    </div>
  );
}

/**
 * An open exercise (spec 6.6, point 4): the answer typed, or written on paper and sent in a photo
 * at the end. Either way the AI corrects it at the end, with the others.
 */
function OpenQuestion({
  item,
  onAnswer,
  onSkip,
}: {
  item: TrainingItem;
  onAnswer: (answer: Answer) => void;
  onSkip: () => void;
}) {
  const [typed, setTyped] = useState('');
  const code = item.kind === 'code';
  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        const text = typed.trim();
        if (text === '') return;
        onAnswer({ answer: { text }, result: null, fileId: null, fileName: null });
      }}
    >
      <Prompt item={item} />
      <div className="flex flex-col gap-2">
        <label htmlFor="training-open-answer" className="font-extrabold">
          {trainingText.yourAnswerLabel}
        </label>
        <Textarea
          id="training-open-answer"
          rows={code ? 8 : 3}
          maxLength={4000}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          spellCheck={!code}
          autoFocus
          className={cn('text-lg', code && 'font-mono text-base')}
        />
      </div>
      <Actions>
        <Button type="button" variant="ghost" onClick={onSkip}>
          {trainingText.skip}
        </Button>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            title={trainingText.onPaperHint}
            onClick={() =>
              onAnswer({
                answer: { text: '', paper: true },
                result: null,
                fileId: null,
                fileName: null,
              })
            }
          >
            <NotebookPen aria-hidden="true" />
            {trainingText.onPaper}
          </Button>
          <Button type="submit" disabled={typed.trim() === ''}>
            {trainingText.validate}
          </Button>
        </div>
      </Actions>
    </form>
  );
}

/** Writing by hand: on paper, with the number of the exercise; the photo comes at the end. */
function PaperQuestion({
  item,
  onAnswer,
  onSkip,
}: {
  item: TrainingItem;
  onAnswer: (answer: Answer) => void;
  onSkip: () => void;
}) {
  return (
    <div className="flex flex-col gap-6">
      <Prompt item={item} />
      <p className="flex items-start gap-3 rounded-2xl border-2 border-border p-5">
        <NotebookPen aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
        {trainingText.paperNumber(item.position)}
      </p>
      <Actions>
        <Button type="button" variant="ghost" onClick={onSkip}>
          {trainingText.skip}
        </Button>
        <Button
          type="button"
          autoFocus
          onClick={() =>
            onAnswer({
              answer: { text: '', paper: true },
              result: null,
              fileId: null,
              fileName: null,
            })
          }
        >
          {trainingText.written}
        </Button>
      </Actions>
    </div>
  );
}

export function Question({
  item,
  trainingId,
  onAnswer,
  onSkip,
}: {
  item: TrainingItem;
  trainingId: string;
  onAnswer: (answer: Answer) => void;
  onSkip: () => void;
}) {
  switch (item.kind) {
    case 'mcq':
      return <ChoiceQuestion item={item} onAnswer={onAnswer} onSkip={onSkip} />;
    case 'flashcard':
      return <CardQuestion item={item} onAnswer={onAnswer} onSkip={onSkip} />;
    case 'practical':
      return (
        <ChallengeQuestion
          item={item}
          trainingId={trainingId}
          onAnswer={onAnswer}
          onSkip={onSkip}
        />
      );
    case 'handwriting':
      return <PaperQuestion item={item} onAnswer={onAnswer} onSkip={onSkip} />;
    case 'recognition':
      return <ReadingQuestion item={item} onAnswer={onAnswer} onSkip={onSkip} />;
    default:
      return <OpenQuestion item={item} onAnswer={onAnswer} onSkip={onSkip} />;
  }
}

/**
 * An open exercise once corrected by the AI (spec 8.10): how it went, the answer (or what the AI
 * read on the photo), its feedback, the answer expected and the notion to look at again.
 */
export function OpenCorrection({ item }: { item: TrainingItem }) {
  const right = item.result === 'correct';
  const answer = item.answer;
  return (
    <li className="flex flex-col gap-3 rounded-2xl border-2 border-border bg-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[13px] font-extrabold text-muted-foreground uppercase">
          {trainingText.exerciseNumber(item.position)}
        </p>
        <p
          className={cn(
            'flex items-center gap-1.5 font-extrabold',
            right ? 'text-accent-foreground' : 'text-destructive',
          )}
        >
          {right ? (
            <Check aria-hidden="true" className="size-5" />
          ) : (
            <X aria-hidden="true" className="size-5" />
          )}
          {item.result ? trainingText.results[item.result] : ''}
        </p>
      </div>
      <p className="font-bold break-words whitespace-pre-line">{item.prompt.text}</p>
      {answer?.read ? (
        <p className="text-muted-foreground">{trainingText.readOnPhoto(answer.read)}</p>
      ) : answer?.paper ? (
        <p className="text-muted-foreground">{trainingText.onPaperAnswer}</p>
      ) : (
        answer?.text && (
          <p
            className={cn(
              'break-words whitespace-pre-line text-muted-foreground',
              item.kind === 'code' && 'font-mono',
            )}
          >
            {trainingText.yourAnswer(answer.text)}
          </p>
        )
      )}
      {item.feedback && <p className="text-foreground">{item.feedback}</p>}
      {!right && item.expected.answer && (
        <p className={cn('break-words whitespace-pre-line', item.kind === 'code' && 'font-mono')}>
          <span className="font-extrabold">{expectedLabel(item)} : </span>
          {item.expected.answer}
        </p>
      )}
      <Citations citations={item.citations} />
    </li>
  );
}

// The correction ------------------------------------------------------------------------------

function correctionMessage(item: TrainingItem, checked: Checked): string {
  const expected = expectedText(item);
  if (isSelfAssessed(item)) {
    return checked.result === 'skipped'
      ? item.kind === 'flashcard'
        ? trainingText.skipped(expected)
        : trainingText.results.skipped
      : trainingText.selfResult[checked.result];
  }
  if (item.kind === 'mcq') {
    if (checked.result === 'correct') return trainingText.rightChoice(expected);
    if (checked.result === 'wrong') return trainingText.wrongChoice(expected);
    return trainingText.skippedChoice(expected);
  }
  if (checked.result === 'correct') {
    const typed = checked.answer.text.trim().toLowerCase();
    return typed === expected ? trainingText.right : trainingText.rightOther(expected);
  }
  if (checked.result === 'wrong') return trainingText.wrong(expected);
  return trainingText.skipped(expected);
}

export function Correction({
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
  const right = checked.result === 'correct';
  const assessed = isSelfAssessed(item);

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
          right || (assessed && checked.result !== 'skipped')
            ? 'border-primary bg-accent text-accent-foreground'
            : 'border-destructive-border bg-destructive-surface text-destructive',
        )}
      >
        {right ? (
          <Check aria-hidden="true" className="mt-0.5 size-6 shrink-0" />
        ) : (
          !assessed && <X aria-hidden="true" className="mt-0.5 size-6 shrink-0" />
        )}
        <div className="flex flex-col gap-1">
          <p className="text-lg font-extrabold">{correctionMessage(item, checked)}</p>
          {checked.result === 'wrong' && item.kind === 'recognition' && (
            <p className="text-foreground">{trainingText.yourAnswer(checked.answer.text)}</p>
          )}
          {checked.result === 'wrong' && item.kind === 'mcq' && (
            <p className="text-foreground">{trainingText.yourChoice(checked.answer.text)}</p>
          )}
          {item.kind === 'practical' && checked.answer.text && (
            <p className="text-foreground">{checked.answer.text}</p>
          )}
          {item.kind === 'practical' && checked.fileName && (
            <p className="text-foreground">{trainingText.shotAdded(checked.fileName)}</p>
          )}
        </div>
      </div>
      {item.kind === 'flashcard' && checked.result !== 'skipped' && <Back item={item} />}
      {item.kind === 'mcq' && item.expected.explanation && (
        <p className="text-foreground">{item.expected.explanation}</p>
      )}
      {item.kind !== 'practical' && <Citations citations={item.citations} />}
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
