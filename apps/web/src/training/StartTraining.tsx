import { kanaExercises, kanaWordCount } from '@damdipedia/shared';
import { Dumbbell } from 'lucide-react';
import { useState } from 'react';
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
import { useSkillItems, useStartTraining } from '@/data/queries';
import type { SkillSummary } from '@/data/repo';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { describeError } from '@/texts/errors';
import { trainingText } from '@/texts/training';
import { countChoices } from './review';

/**
 * « S'entraîner » in the panel of a skill (spec 6.6). For now the app makes alone, without the
 * AI, the reading of the kana among its things to know: the button shows only then.
 */
export function StartTraining({ skill, spaceId }: { skill: SkillSummary; spaceId: string }) {
  const items = useSkillItems(skill.id);
  const [open, setOpen] = useState(false);
  const available = kanaWordCount(items.data ?? []);
  if (available === 0) return null;

  return (
    <>
      <Button variant="outline" className="self-start" onClick={() => setOpen(true)}>
        <Dumbbell aria-hidden="true" className="size-5" />
        {trainingText.start}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          {open && (
            <StartForm
              skill={skill}
              spaceId={spaceId}
              items={items.data ?? []}
              available={available}
              onCancel={() => setOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function StartForm({
  skill,
  spaceId,
  items,
  available,
  onCancel,
}: {
  skill: SkillSummary;
  spaceId: string;
  items: ReadonlyArray<{ id: string; label: string; done: boolean }>;
  available: number;
  onCancel: () => void;
}) {
  const choices = countChoices(available);
  const [count, setCount] = useState(choices.includes(10) ? 10 : (choices.at(-1) ?? 1));
  const start = useStartTraining();
  const navigate = useNavigate();
  const title = skill.title.trim() || common.untitled;

  async function begin() {
    try {
      const id = await start.mutateAsync({
        spaceId,
        title: trainingText.title(title),
        format: 'recognition',
        generator: 'local',
        knowledge: 'base',
        targetIds: [skill.id],
        items: kanaExercises(items, count),
      });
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
        <DialogDescription>{trainingText.startIntro(available)}</DialogDescription>
      </DialogHeader>
      {choices.length > 1 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 font-extrabold">{trainingText.count}</legend>
          <div className="flex flex-wrap gap-2">
            {choices.map((choice) => (
              <label
                key={choice}
                className={cn(
                  'flex h-11 min-w-14 cursor-pointer items-center justify-center rounded-xl border-2 px-4 font-extrabold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                  count === choice
                    ? 'border-primary bg-accent text-accent-foreground'
                    : 'border-border-strong text-foreground hover:bg-secondary',
                )}
              >
                <input
                  type="radio"
                  name="training-count"
                  value={choice}
                  checked={count === choice}
                  onChange={() => setCount(choice)}
                  className="sr-only"
                />
                {trainingText.countOption(choice)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {start.isError && <Problem>{describeError(start.error)}</Problem>}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {common.cancel}
        </Button>
        <Button type="submit" disabled={start.isPending}>
          {start.isPending ? trainingText.starting : trainingText.begin}
        </Button>
      </DialogFooter>
    </form>
  );
}
