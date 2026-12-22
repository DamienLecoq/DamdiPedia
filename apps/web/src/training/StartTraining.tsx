import {
  AI_TRAINING_COUNTS,
  difficultyOfLevel,
  kanaExercises,
  kanaWordCount,
  TRAINING_DIFFICULTIES,
  TRAINING_REQUEST_MAX,
  type ReadyTrainingKind,
  type TrainingDifficulty,
} from '@damdipedia/shared';
import { Dumbbell } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/form-controls';
import { useGenerateTraining, useSkillItems, useSpaces, useStartTraining } from '@/data/queries';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { describeError } from '@/texts/errors';
import { difficultyNames, formatHints, formatNames, trainingText } from '@/texts/training';
import { countChoices, offeredFormats } from './review';

/**
 * What a training aims at (spec 6.6): a skill, maybe one of its things to know first (from the
 * next step), or an entry (a lesson, a song, a course note…).
 */
export type TrainingTarget =
  | { kind: 'skill'; id: string; title: string; level: number; itemId?: string | null }
  | { kind: 'entry'; id: string; title: string };

/** « S'entraîner »: the button, and the dialog it opens. */
export function StartTraining({
  target,
  spaceId,
  variant = 'outline',
  size,
  className,
  label,
}: {
  target: TrainingTarget;
  spaceId: string;
  variant?: 'outline' | 'primary';
  size?: 'sm';
  className?: string;
  /** The button's accessible name, when « S’entraîner » alone would not say on what. */
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant={variant}
        size={size}
        className={className}
        aria-label={label}
        onClick={() => setOpen(true)}
      >
        <Dumbbell aria-hidden="true" className={size === 'sm' ? undefined : 'size-5'} />
        {trainingText.start}
      </Button>
      <TrainingDialog open={open} onOpenChange={setOpen} target={target} spaceId={spaceId} />
    </>
  );
}

/** The choices of a training: the format, how many, how hard, and maybe a free request. */
export function TrainingDialog({
  open,
  onOpenChange,
  target,
  spaceId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: TrainingTarget;
  spaceId: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open && (
          <StartForm target={target} spaceId={spaceId} onCancel={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Choices<T extends string | number>({
  legend,
  name,
  options,
  value,
  onChange,
  label,
  hint,
}: {
  legend: string;
  name: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  label: (option: T) => string;
  hint?: (option: T) => ReactNode;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 font-extrabold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option}
            className={cn(
              'flex min-h-11 min-w-14 cursor-pointer flex-col items-start justify-center rounded-xl border-2 px-4 py-1.5 font-extrabold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
              value === option
                ? 'border-primary bg-accent text-accent-foreground'
                : 'border-border-strong text-foreground hover:bg-secondary',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
              className="sr-only"
            />
            {label(option)}
            {hint && (
              <span className="text-[13px] font-bold text-muted-foreground">{hint(option)}</span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function defaultCount(format: ReadyTrainingKind, choices: readonly number[]): number {
  if (format === 'practical') return choices[0] ?? 1;
  return choices.includes(10) ? 10 : (choices.at(-1) ?? 1);
}

function StartForm({
  target,
  spaceId,
  onCancel,
}: {
  target: TrainingTarget;
  spaceId: string;
  onCancel: () => void;
}) {
  const spaces = useSpaces();
  // The reading of kana is made without the AI from the things to know of a skill.
  const items = useSkillItems(target.kind === 'skill' ? target.id : '');
  const kana = target.kind === 'skill' ? kanaWordCount(items.data ?? []) : 0;
  const preferred = spaces.data?.find((space) => space.id === spaceId)?.training_formats ?? [];
  const formats = offeredFormats(preferred, kana > 0);

  const [chosen, setChosen] = useState<ReadyTrainingKind | null>(null);
  const format = chosen ?? formats[0] ?? 'mcq';
  // The formats of the space first; the others behind « Plus de formats ».
  const [allFormats, setAllFormats] = useState(false);
  const usual = formats.filter((option) => preferred.includes(option));
  const listed = allFormats || usual.length === 0 ? formats : [...new Set([...usual, format])];
  const counts = format === 'recognition' ? countChoices(kana) : [...AI_TRAINING_COUNTS[format]];
  const [chosenCount, setCount] = useState<number | null>(null);
  const count =
    chosenCount !== null && counts.includes(chosenCount)
      ? chosenCount
      : defaultCount(format, counts);
  const [difficulty, setDifficulty] = useState<TrainingDifficulty>(
    target.kind === 'skill' ? difficultyOfLevel(target.level) : 'medium',
  );
  const [request, setRequest] = useState('');

  const generate = useGenerateTraining();
  const start = useStartTraining();
  const navigate = useNavigate();
  const title = target.title.trim() || common.untitled;
  const busy = generate.isPending || start.isPending;
  const failure = generate.error ?? start.error;
  const local = format === 'recognition';

  async function begin() {
    try {
      let id: string;
      if (local) {
        id = await start.mutateAsync({
          spaceId,
          title: trainingText.title(title),
          format: 'recognition',
          generator: 'local',
          knowledge: 'base',
          targetIds: [target.id],
          items: kanaExercises(items.data ?? [], count),
        });
      } else {
        const training = await generate.mutateAsync({
          space_id: spaceId,
          skill_id: target.kind === 'skill' ? target.id : null,
          entry_id: target.kind === 'entry' ? target.id : null,
          item_id: target.kind === 'skill' ? (target.itemId ?? null) : null,
          format,
          count,
          difficulty,
          request: request.trim() || null,
        });
        id = await start.mutateAsync({
          spaceId,
          title: training.title || trainingText.aiTitle(formatNames[format], title),
          format,
          generator: 'ai',
          knowledge: training.knowledge,
          difficulty,
          targetIds: [target.id],
          items: training.items,
        });
      }
      void navigate(`/entrainements/${id}`);
    } catch {
      // Shown under the choices.
    }
  }

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void begin();
      }}
    >
      <DialogHeader>
        <DialogTitle>{trainingText.startTitle}</DialogTitle>
        <DialogDescription>
          {local ? trainingText.startIntro(kana) : trainingText.startIntroAi(title)}
        </DialogDescription>
      </DialogHeader>
      {formats.length > 1 && (
        <div className="flex flex-col gap-2">
          <Choices
            legend={trainingText.format}
            name="training-format"
            options={listed}
            value={format}
            onChange={setChosen}
            label={(option) => formatNames[option]}
            hint={(option) =>
              preferred.includes(option) ? trainingText.preferred : formatHints[option]
            }
          />
          {listed.length < formats.length && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => setAllFormats(true)}
            >
              {trainingText.moreFormats}
            </Button>
          )}
        </div>
      )}
      {counts.length > 1 && (
        <Choices
          legend={format === 'practical' ? trainingText.countChallenges : trainingText.count}
          name="training-count"
          options={counts}
          value={count}
          onChange={setCount}
          label={trainingText.countOption}
        />
      )}
      {!local && (
        <>
          <Choices
            legend={trainingText.difficulty}
            name="training-difficulty"
            options={TRAINING_DIFFICULTIES}
            value={difficulty}
            onChange={setDifficulty}
            label={(option) => difficultyNames[option]}
          />
          <div className="flex flex-col gap-2">
            <label htmlFor="training-request" className="font-extrabold">
              {trainingText.request}
            </label>
            <Textarea
              id="training-request"
              rows={2}
              maxLength={TRAINING_REQUEST_MAX}
              placeholder={trainingText.requestPlaceholder}
              value={request}
              onChange={(event) => setRequest(event.target.value)}
            />
          </div>
        </>
      )}
      {failure && <Problem>{describeError(failure)}</Problem>}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {common.cancel}
        </Button>
        <Button type="submit" disabled={busy}>
          {generate.isPending
            ? trainingText.generating
            : start.isPending
              ? trainingText.starting
              : trainingText.begin}
        </Button>
      </DialogFooter>
    </form>
  );
}
