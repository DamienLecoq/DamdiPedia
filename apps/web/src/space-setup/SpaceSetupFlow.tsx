import {
  type Block,
  kindHasOptions,
  SETUP_LIMITS,
  type SetupQuestion,
  type Space,
} from '@damdipedia/shared';
import { Check, LoaderCircle, Plus } from 'lucide-react';
import { blockName, blockSummary } from '@/blocks/starter';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { FormField, Problem } from '@/components/common';
import { LineItem } from '@/components/LineItem';
import { ColorSwatches } from '@/components/pickers';
import { Button } from '@/components/ui/button';
import { DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Checkbox, Textarea } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import {
  useCreateSpace,
  useCreateSpaceWithTypes,
  useGoals,
  useSetupProposal,
  useSetupQuestions,
  useSpaces,
  useTypes,
} from '@/data/queries';
import type { GoalSummary } from '@/data/repo';
import { ApiError } from '@/lib/api';
import { nextSpaceColor, type SpaceColor } from '@/lib/space-colors';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { describeError } from '@/texts/errors';
import { spaceSetupErrors, spaceSetupText, spacesText } from '@/texts/spaces';
import { formatHints, formatNames } from '@/texts/training';
import { fieldKindLabels } from '@/texts/types';
import { OptionsEditor } from '@/type-editor/OptionsEditor';
import { withExample } from './answer';
import { goalsForSpace } from './goals';
import {
  creationOf,
  keptFormats,
  widgetLabel,
  actionLabel,
  automationLabel,
  fieldSummary,
  hasProblems,
  keptCount,
  keptBlocks,
  keptFields,
  lineCount,
  reviewOf,
  skillProblem,
  skillSummary,
  targetLeftOut,
  typeProblems,
  typeTargets,
  viewAvailable,
  viewProblem,
  viewSummary,
  type BlockLine,
  type FieldLine,
  type SetupReview,
  type SkillLine,
  type TypeLine,
  type TypeTarget,
  type ViewLine,
} from './review';
import { SpaceGoalsField } from './SpaceGoalsField';

/**
 * Guided creation of a space (spec 6.2): its name, a sentence of context and the goals it takes
 * in, a few questions of the AI answered one at a time, then the types of entries, the views and
 * the skills it proposes, reviewed before anything is created. « Commencer vide » creates the
 * space with its goals alone, at every step.
 */

type Step = 'start' | 'asking' | 'question' | 'proposing' | 'review';

const actionsClass = 'flex flex-wrap items-center gap-x-5 gap-y-3';
const problemClass = 'text-sm font-bold text-destructive';

/** The code of the `api` Worker's error, and the sentence that explains it. */
function setupError(error: unknown): { code: string; message: string } {
  const code = error instanceof ApiError ? error.code : '';
  const known = Object.hasOwn(spaceSetupErrors, code)
    ? spaceSetupErrors[code as keyof typeof spaceSetupErrors]
    : undefined;
  return { code, message: known ?? spaceSetupErrors.other };
}

function toggle(set: ReadonlySet<string>, key: string, on: boolean): ReadonlySet<string> {
  const next = new Set(set);
  if (on) next.add(key);
  else next.delete(key);
  return next;
}

export function SpaceSetupFlow({
  onDone,
  onCreated,
  goalId,
}: {
  onDone: () => void;
  /** Called with the new space instead of opening it: the person stays where they are. */
  onCreated: ((space: Space) => void) | undefined;
  /** The goal it is made for. */
  goalId: string | undefined;
}) {
  const navigate = useNavigate();
  const spaces = useSpaces();
  // Loaded now: the review names the person's types that the AI proposes to use again.
  const types = useTypes();
  const goals = useGoals();
  const askQuestions = useSetupQuestions();
  const propose = useSetupProposal();
  const createSpace = useCreateSpace();
  const createWithTypes = useCreateSpaceWithTypes();

  const [step, setStep] = useState<Step>('start');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState<SpaceColor | null>(null);
  const [questions, setQuestions] = useState<SetupQuestion[]>([]);
  const [answers, setAnswers] = useState<(string | null)[]>([]);
  const [review, setReview] = useState<SetupReview | null>(null);
  // The goals checked or unchecked by hand; the others follow the name.
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(
    () => new Map(goalId === undefined ? [] : [[goalId, true]]),
  );

  const { about, others } = goalsForSpace(goals.data ?? [], name, goalId, chosen);
  // One its name speaks of is taken in, unless it is in a space already.
  const isKept = (goal: GoalSummary) =>
    chosen.get(goal.id) ?? (goal.space_ids.length === 0 && about.includes(goal));
  const kept = [...about, ...others].filter(isKept);
  // The one it is made for does not wait for the goals to be read.
  const goalIds = goals.data ? kept.map((goal) => goal.id) : goalId ? [goalId] : [];

  const chosenColor = color ?? nextSpaceColor((spaces.data ?? []).map((space) => space.color));
  const basics = { name: name.trim(), description: description.trim() || null };
  // What the AI is told of them: their titles say what the space is for.
  const goalTitles = kept
    .map((goal) => goal.title.trim().slice(0, SETUP_LIMITS.goalTitle))
    .filter((title) => title !== '')
    .slice(0, SETUP_LIMITS.goals);
  const told = goalTitles.length > 0 ? { ...basics, goals: goalTitles } : basics;
  const creating = createSpace.isPending || createWithTypes.isPending;
  const creationError = createSpace.error ?? createWithTypes.error;

  function finish(space: Space) {
    onDone();
    if (onCreated) onCreated(space);
    else void navigate(`/espaces/${space.id}`);
  }

  async function startEmpty() {
    try {
      finish(await createSpace.mutateAsync({ ...basics, color: chosenColor, goalIds }));
    } catch {
      // Shown from the mutation state.
    }
  }

  async function ask() {
    setStep('asking');
    try {
      const response = await askQuestions.mutateAsync(told);
      setQuestions(response.questions);
      setAnswers([]);
      setStep('question');
    } catch {
      // Shown from the mutation state.
    }
  }

  async function proposeFrom(given: (string | null)[]) {
    setAnswers(given);
    setStep('proposing');
    try {
      const proposal = await propose.mutateAsync({
        ...told,
        answers: questions
          .slice(0, given.length)
          .map((question, index) => ({ question: question.text, answer: given[index] ?? null })),
      });
      setReview(reviewOf(proposal, types.data ?? []));
      setStep('review');
    } catch {
      // Shown from the mutation state.
    }
  }

  function answer(value: string | null) {
    const given = [...answers, value];
    if (given.length >= questions.length) void proposeFrom(given);
    else setAnswers(given);
  }

  async function validate() {
    if (!review) return;
    try {
      const { dashboard, actions, automations, ...creation } = creationOf(review);
      finish(
        await createWithTypes.mutateAsync({
          space: {
            ...basics,
            color: chosenColor,
            training_formats: keptFormats(review),
            dashboard,
            actions,
            automations,
          },
          ...creation,
          goalIds,
        }),
      );
    } catch {
      // Shown from the mutation state.
    }
  }

  const problem = creationError && <Problem>{describeError(creationError)}</Problem>;
  const emptyLink = (
    <Button variant="link" disabled={creating} onClick={() => void startEmpty()}>
      {createSpace.isPending ? spaceSetupText.creating : spaceSetupText.empty}
    </Button>
  );

  if (step === 'start') {
    return (
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (basics.name) void ask();
        }}
      >
        <DialogHeader>
          <DialogTitle>{spacesText.newTitle}</DialogTitle>
          <p className="text-muted-foreground">{spacesText.newIntro}</p>
        </DialogHeader>

        <FormField label={spacesText.name} htmlFor="new-space-name">
          <Input
            id="new-space-name"
            autoFocus
            required
            maxLength={80}
            placeholder={spacesText.namePlaceholder}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </FormField>

        <div className="flex flex-col gap-2">
          <p id="new-space-color" className="text-[15px] font-extrabold text-sidebar-foreground">
            {spacesText.color}
          </p>
          <ColorSwatches value={chosenColor} onChange={setColor} labelledBy="new-space-color" />
        </div>

        <FormField
          label={
            <>
              {spacesText.description}{' '}
              <span className="font-bold text-muted-foreground">({common.optional})</span>
            </>
          }
          htmlFor="new-space-description"
        >
          <Textarea
            id="new-space-description"
            rows={2}
            maxLength={400}
            placeholder={spacesText.descriptionPlaceholder}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </FormField>

        <SpaceGoalsField
          about={about}
          others={others}
          isKept={isKept}
          onKeep={(goal, on) => setChosen((current) => new Map(current).set(goal.id, on))}
        />

        <p className="text-[15px] text-muted-foreground">{spaceSetupText.startHint}</p>
        {problem}
        <div className={actionsClass}>
          <Button type="submit" disabled={!basics.name || creating}>
            {spaceSetupText.withAi}
          </Button>
          <Button
            variant="outline"
            disabled={!basics.name || creating}
            onClick={() => void startEmpty()}
          >
            {createSpace.isPending ? spaceSetupText.creating : spaceSetupText.empty}
          </Button>
        </div>
      </form>
    );
  }

  if (step === 'asking' || step === 'proposing') {
    const call = step === 'asking' ? askQuestions : propose;
    if (call.isError) {
      const { code, message } = setupError(call.error);
      // Trying again would fail the same way: starting empty comes first.
      const quota = code === 'ai_quota';
      return (
        <div className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{spaceSetupText.failedTitle}</DialogTitle>
          </DialogHeader>
          <Problem>{message}</Problem>
          {problem}
          <div className={actionsClass}>
            {!quota && (
              <Button
                autoFocus
                disabled={creating}
                onClick={() => void (step === 'asking' ? ask() : proposeFrom(answers))}
              >
                {spaceSetupText.retry}
              </Button>
            )}
            <Button
              variant={quota ? 'primary' : 'outline'}
              autoFocus={quota}
              disabled={creating}
              onClick={() => void startEmpty()}
            >
              {createSpace.isPending ? spaceSetupText.creating : spaceSetupText.empty}
            </Button>
          </div>
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-4">
        <DialogHeader>
          <DialogTitle>
            {step === 'asking' ? spaceSetupText.askingTitle : spaceSetupText.proposingTitle}
          </DialogTitle>
        </DialogHeader>
        <p role="status" className="flex items-center gap-3 text-muted-foreground">
          <LoaderCircle
            aria-hidden="true"
            className="size-5 shrink-0 animate-spin motion-reduce:animate-none"
          />
          {step === 'asking' ? spaceSetupText.asking : spaceSetupText.proposing}
        </p>
        {problem}
        <div className={actionsClass}>{emptyLink}</div>
      </div>
    );
  }

  if (step === 'question') {
    const index = answers.length;
    const question = questions[index];
    if (!question) return null;
    return (
      <QuestionStep
        // A new question starts with an empty answer.
        key={index}
        question={question}
        index={index}
        total={questions.length}
        busy={creating}
        onAnswer={answer}
        onStop={(text) => void proposeFrom(text === null ? answers : [...answers, text])}
        problem={problem}
        emptyLink={emptyLink}
      />
    );
  }

  if (!review) return null;
  return (
    <ReviewStep
      spaceName={basics.name}
      accountTypes={types.data ?? []}
      review={review}
      onChange={setReview}
      busy={creating}
      validating={createWithTypes.isPending}
      onValidate={() => void validate()}
      problem={problem}
      emptyLink={emptyLink}
    />
  );
}

function QuestionStep({
  question,
  index,
  total,
  busy,
  onAnswer,
  onStop,
  problem,
  emptyLink,
}: {
  question: SetupQuestion;
  index: number;
  total: number;
  busy: boolean;
  /** `null`: « Je ne sais pas ». */
  onAnswer: (answer: string | null) => void;
  /** Goes to the proposal with the answers given, and this one if written. */
  onStop: (answer: string | null) => void;
  problem: ReactNode;
  emptyLink: ReactNode;
}) {
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const last = index === total - 1;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (text.trim()) onAnswer(text.trim());
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      <DialogHeader>
        <p className="text-[15px] font-extrabold text-muted-foreground">
          {spaceSetupText.questionCount(index + 1, total)}
        </p>
        <DialogTitle>{question.text}</DialogTitle>
      </DialogHeader>
      <Textarea
        ref={field}
        aria-label={spaceSetupText.answer}
        aria-describedby="space-setup-answer-hint"
        autoFocus
        rows={3}
        maxLength={1000}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
      />
      <p
        id="space-setup-answer-hint"
        // No Shift key on a phone's keyboard: the hint is for a computer.
        className="-mt-2 hidden text-sm text-muted-foreground sm:block"
      >
        {spaceSetupText.answerHint}
      </p>
      {question.examples.length > 0 && (
        <div role="group" aria-label={spaceSetupText.examples} className="flex flex-wrap gap-2">
          {question.examples.map((example) => (
            <Button
              key={example}
              variant="outline"
              size="sm"
              className="h-10 rounded-full px-3.5"
              onClick={() => {
                setText((current) => withExample(current, example));
                field.current?.focus();
              }}
            >
              <Plus aria-hidden="true" className="size-4" />
              {example}
            </Button>
          ))}
        </div>
      )}
      {problem}
      <div className={actionsClass}>
        <Button type="submit" disabled={busy || !text.trim()}>
          {last ? spaceSetupText.seeProposal : spaceSetupText.next}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => onAnswer(null)}>
          {spaceSetupText.dontKnow}
        </Button>
        {!last && (
          <Button variant="link" disabled={busy} onClick={() => onStop(text.trim() || null)}>
            {spaceSetupText.stop}
          </Button>
        )}
        {emptyLink}
      </div>
    </form>
  );
}

function FieldRow({
  id,
  field,
  targets,
  problems,
  onChange,
}: {
  id: string;
  field: FieldLine;
  /** The types a link to an entry may name. */
  targets: ReadonlyMap<string, TypeTarget>;
  problems: string[];
  onChange: (field: FieldLine) => void;
}) {
  const { def, kept } = field;
  const leftOut = kept ? targetLeftOut(def, targets) : undefined;
  return (
    <li
      className={cn(
        'flex flex-col gap-3 rounded-xl border-2 p-3',
        kept ? 'border-border-strong' : 'border-border',
      )}
    >
      <div className="flex items-start gap-3">
        <Checkbox
          className="mt-3 size-6"
          aria-label={spaceSetupText.keep(def.label.trim() || fieldKindLabels[def.kind])}
          checked={kept}
          onChange={(event) => onChange({ ...field, kept: event.target.checked })}
        />
        <div className={cn('flex min-w-0 flex-1 flex-col gap-1.5', !kept && 'opacity-60')}>
          <Input
            aria-label={spaceSetupText.itemName}
            className="h-11"
            maxLength={60}
            disabled={!kept}
            value={def.label}
            onChange={(event) => onChange({ ...field, def: { ...def, label: event.target.value } })}
          />
          <p className="text-sm text-muted-foreground">{fieldSummary(def, targets)}</p>
          {leftOut && <p className="text-sm font-bold text-muted-foreground">{leftOut}</p>}
        </div>
      </div>
      {kept && kindHasOptions(def.kind) && (
        <div className="sm:pl-9">
          <OptionsEditor id={id} def={def} onChange={(next) => onChange({ ...field, def: next })} />
        </div>
      )}
      {problems.map((problem) => (
        <p key={problem} className={problemClass}>
          {problem}
        </p>
      ))}
    </li>
  );
}

/** A block of a proposed template: kept or left out, its title changed. */
function BlockRow({ item, onChange }: { item: BlockLine; onChange: (item: BlockLine) => void }) {
  const { block, kept } = item;
  return (
    <li
      className={cn(
        'flex items-start gap-3 rounded-xl border-2 p-3',
        kept ? 'border-border-strong' : 'border-border',
      )}
    >
      <Checkbox
        className="mt-3 size-6"
        aria-label={spaceSetupText.keep(blockName(block))}
        checked={kept}
        onChange={(event) => onChange({ ...item, kept: event.target.checked })}
      />
      <div className={cn('flex min-w-0 flex-1 flex-col gap-1.5', !kept && 'opacity-60')}>
        <Input
          aria-label={spaceSetupText.itemName}
          className="h-11"
          maxLength={80}
          disabled={!kept}
          value={block.config.title}
          onChange={(event) =>
            onChange({
              ...item,
              block: { ...block, config: { ...block.config, title: event.target.value } } as Block,
            })
          }
        />
        <p className="text-sm text-muted-foreground">{blockSummary(block)}</p>
      </div>
    </li>
  );
}

function ReviewStep({
  spaceName,
  accountTypes,
  review,
  onChange,
  busy,
  validating,
  onValidate,
  problem,
  emptyLink,
}: {
  spaceName: string;
  accountTypes: readonly { id: string; name: string }[];
  review: SetupReview;
  onChange: (review: SetupReview) => void;
  busy: boolean;
  validating: boolean;
  onValidate: () => void;
  problem: ReactNode;
  emptyLink: ReactNode;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const total = lineCount(review);
  const kept = keptCount(review);
  const blocked = hasProblems(review);
  const targets = typeTargets(review, accountTypes);

  let validateLabel: string = spaceSetupText.validateSome(kept);
  if (kept === 0) validateLabel = spaceSetupText.empty;
  else if (kept === total) validateLabel = spaceSetupText.validateAll;

  function changeType(key: string, change: (line: TypeLine) => TypeLine) {
    onChange({
      ...review,
      types: review.types.map((line) => (line.key === key ? change(line) : line)),
    });
  }

  function typeItem(line: TypeLine) {
    const id = `space-setup-${line.key}`;
    const problems = typeProblems(line);
    const names = [
      ...keptFields(line).map((def) => def.label.trim() || fieldKindLabels[def.kind]),
      ...keptBlocks(line).map(blockName),
    ];
    return (
      <LineItem
        key={line.key}
        id={id}
        label={spaceSetupText.createType(line.name.trim() || common.untitled)}
        detail={names.length > 0 ? spaceSetupText.contentsList(names) : spaceSetupText.noField}
        checked={line.kept}
        onCheckedChange={(on) => changeType(line.key, (current) => ({ ...current, kept: on }))}
        open={open.has(line.key)}
        onOpenChange={(on) => setOpen((set) => toggle(set, line.key, on))}
      >
        {line.reason && <p className="text-sm text-muted-foreground">{line.reason}</p>}
        <FormField label={spaceSetupText.typeName} htmlFor={`${id}-name`}>
          <Input
            id={`${id}-name`}
            maxLength={60}
            value={line.name}
            onChange={(event) =>
              changeType(line.key, (current) => ({ ...current, name: event.target.value }))
            }
          />
        </FormField>
        {line.kept && problems.name && <p className={problemClass}>{problems.name}</p>}
        {line.fields.length + line.blocks.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-[15px] font-extrabold text-sidebar-foreground">
              {spaceSetupText.contents}
            </legend>
            <ul className="flex flex-col gap-3">
              {line.fields.map((field) => (
                <FieldRow
                  key={field.def.key}
                  id={`${id}-${field.def.key}`}
                  field={field}
                  targets={targets}
                  problems={line.kept ? (problems.fields.get(field.def.key) ?? []) : []}
                  onChange={(next) =>
                    changeType(line.key, (current) => ({
                      ...current,
                      fields: current.fields.map((candidate) =>
                        candidate.def.key === field.def.key ? next : candidate,
                      ),
                    }))
                  }
                />
              ))}
              {line.blocks.map((item, index) => (
                <BlockRow
                  // Blocks have no id: their place is theirs in the proposal.
                  key={`bloc-${index}`}
                  item={item}
                  onChange={(next) =>
                    changeType(line.key, (current) => ({
                      ...current,
                      blocks: current.blocks.map((candidate, at) =>
                        at === index ? next : candidate,
                      ),
                    }))
                  }
                />
              ))}
            </ul>
          </fieldset>
        )}
      </LineItem>
    );
  }

  function changeView(key: string, change: (line: ViewLine) => ViewLine) {
    onChange({
      ...review,
      views: review.views.map((line) => (line.key === key ? change(line) : line)),
    });
  }

  function viewItem(line: ViewLine) {
    const id = `space-setup-${line.key}`;
    const available = viewAvailable(review, line);
    const typeName = targets.get(line.typeId)?.name ?? '';
    const problem = line.kept && available ? viewProblem(line) : undefined;
    return (
      <LineItem
        key={line.key}
        id={id}
        label={spaceSetupText.createView(line.name.trim() || common.untitled)}
        detail={
          available ? viewSummary(review, line, targets) : spaceSetupText.viewLeftOut(typeName)
        }
        checked={line.kept}
        onCheckedChange={(on) => changeView(line.key, (current) => ({ ...current, kept: on }))}
        open={open.has(line.key)}
        onOpenChange={(on) => setOpen((set) => toggle(set, line.key, on))}
      >
        {line.reason && <p className="text-sm text-muted-foreground">{line.reason}</p>}
        <FormField label={spaceSetupText.viewName} htmlFor={`${id}-name`}>
          <Input
            id={`${id}-name`}
            maxLength={60}
            value={line.name}
            onChange={(event) =>
              changeView(line.key, (current) => ({ ...current, name: event.target.value }))
            }
          />
        </FormField>
        {problem && <p className={problemClass}>{problem}</p>}
      </LineItem>
    );
  }

  function changeSkill(key: string, change: (line: SkillLine) => SkillLine) {
    onChange({
      ...review,
      skills: review.skills.map((line) => (line.key === key ? change(line) : line)),
    });
  }

  function skillItem(line: SkillLine) {
    const id = `space-setup-${line.key}`;
    const problem = line.kept ? skillProblem(line) : undefined;
    return (
      <LineItem
        key={line.key}
        id={id}
        label={spaceSetupText.createSkill(line.title.trim() || common.untitled)}
        detail={skillSummary(review, line)}
        checked={line.kept}
        onCheckedChange={(on) => changeSkill(line.key, (current) => ({ ...current, kept: on }))}
        open={open.has(line.key)}
        onOpenChange={(on) => setOpen((set) => toggle(set, line.key, on))}
      >
        {line.reason && <p className="text-sm text-muted-foreground">{line.reason}</p>}
        <FormField label={spaceSetupText.skillTitle} htmlFor={`${id}-title`}>
          <Input
            id={`${id}-title`}
            maxLength={200}
            value={line.title}
            onChange={(event) =>
              changeSkill(line.key, (current) => ({ ...current, title: event.target.value }))
            }
          />
        </FormField>
        {problem && <p className={problemClass}>{problem}</p>}
        {line.items.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-[15px] font-extrabold text-sidebar-foreground">
              {spaceSetupText.items}
            </legend>
            <ul className="flex flex-col gap-2">
              {line.items.map((item) => (
                <li key={item.key} className="flex items-center gap-3">
                  <Checkbox
                    className="size-6"
                    aria-label={spaceSetupText.keepItem(item.label.trim() || common.untitled)}
                    checked={item.kept}
                    onChange={(event) =>
                      changeSkill(line.key, (current) => ({
                        ...current,
                        items: current.items.map((candidate) =>
                          candidate.key === item.key
                            ? { ...candidate, kept: event.target.checked }
                            : candidate,
                        ),
                      }))
                    }
                  />
                  <Input
                    aria-label={spaceSetupText.itemLabel}
                    className={cn('h-11', !item.kept && 'opacity-60')}
                    maxLength={300}
                    disabled={!item.kept}
                    value={item.label}
                    onChange={(event) =>
                      changeSkill(line.key, (current) => ({
                        ...current,
                        items: current.items.map((candidate) =>
                          candidate.key === item.key
                            ? { ...candidate, label: event.target.value }
                            : candidate,
                        ),
                      }))
                    }
                  />
                </li>
              ))}
            </ul>
          </fieldset>
        )}
      </LineItem>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{spaceSetupText.reviewTitle}</DialogTitle>
      </DialogHeader>
      {total > 0 && <p className="text-muted-foreground">{spaceSetupText.reviewIntro}</p>}
      <div className="flex items-start gap-3 rounded-xl bg-secondary p-4">
        <Check aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" strokeWidth={3} />
        <p>{spaceSetupText.space(spaceName)}</p>
      </div>
      {total === 0 ? (
        <p>{spaceSetupText.nothing}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {review.types.map(typeItem)}
          {review.reuse.map((line) => (
            <LineItem
              key={line.key}
              id={`space-setup-${line.key}`}
              label={spaceSetupText.reuseType(line.name)}
              detail={line.reason || undefined}
              checked={line.kept}
              onCheckedChange={(on) =>
                onChange({
                  ...review,
                  reuse: review.reuse.map((candidate) =>
                    candidate.key === line.key ? { ...candidate, kept: on } : candidate,
                  ),
                })
              }
              open={false}
              onOpenChange={() => undefined}
            />
          ))}
          {review.views.map(viewItem)}
          {review.skills.map(skillItem)}
          {review.formats.map((line) => (
            <LineItem
              key={line.key}
              id={`space-setup-${line.key}`}
              label={spaceSetupText.proposeFormat(formatNames[line.format])}
              detail={line.reason || formatHints[line.format]}
              checked={line.kept}
              onCheckedChange={(on) =>
                onChange({
                  ...review,
                  formats: review.formats.map((candidate) =>
                    candidate.key === line.key ? { ...candidate, kept: on } : candidate,
                  ),
                })
              }
              open={false}
              onOpenChange={() => undefined}
            />
          ))}
          {review.widgets.map((line) => (
            <LineItem
              key={line.key}
              id={`space-setup-${line.key}`}
              label={spaceSetupText.proposeWidget(widgetLabel(review, line))}
              detail={line.reason || undefined}
              checked={line.kept}
              onCheckedChange={(on) =>
                onChange({
                  ...review,
                  widgets: review.widgets.map((candidate) =>
                    candidate.key === line.key ? { ...candidate, kept: on } : candidate,
                  ),
                })
              }
              open={false}
              onOpenChange={() => undefined}
            />
          ))}
          {review.actions.map((line) => (
            <LineItem
              key={line.key}
              id={`space-setup-${line.key}`}
              label={actionLabel(review, line)}
              detail={line.reason || undefined}
              checked={line.kept}
              onCheckedChange={(on) =>
                onChange({
                  ...review,
                  actions: review.actions.map((candidate) =>
                    candidate.key === line.key ? { ...candidate, kept: on } : candidate,
                  ),
                })
              }
              open={false}
              onOpenChange={() => undefined}
            />
          ))}
          {review.automations.map((line) => (
            <LineItem
              key={line.key}
              id={`space-setup-${line.key}`}
              label={automationLabel(review, line)}
              detail={line.reason || undefined}
              checked={line.kept}
              onCheckedChange={(on) =>
                onChange({
                  ...review,
                  automations: review.automations.map((candidate) =>
                    candidate.key === line.key ? { ...candidate, kept: on } : candidate,
                  ),
                })
              }
              open={false}
              onOpenChange={() => undefined}
            />
          ))}
        </ul>
      )}
      {blocked && <Problem>{spaceSetupText.fixFirst}</Problem>}
      {problem}
      <div className={actionsClass}>
        <Button
          // The one thing to do on this screen: everything is checked by default.
          autoFocus
          disabled={busy || blocked}
          onClick={onValidate}
        >
          {validating ? spaceSetupText.creating : validateLabel}
        </Button>
        {kept > 0 && emptyLink}
      </div>
    </div>
  );
}
