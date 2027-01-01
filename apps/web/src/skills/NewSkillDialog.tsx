import { useState, type FormEvent } from 'react';
import { FormField, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/form-controls';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useCreateGoals, useCreateSkill } from '@/data/queries';
import { describeError } from '@/texts/errors';
import { goalsText, skillsText } from '@/texts/skills';

/**
 * « Nouvelle compétence » or « Nouvel objectif »: its name, then the skill opens in its panel, the
 * goal on its page. A goal is for this year, with the others of the calendar, unless unchecked.
 */
export function NewSkillDialog({
  kind = 'skill',
  spaceId,
  open,
  onOpenChange,
  onCreated,
}: {
  kind?: 'skill' | 'goal';
  spaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (skillId: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* Mounted while open: each opening starts afresh. */}
        <NewSkillForm kind={kind} spaceId={spaceId} onCreated={onCreated} />
      </DialogContent>
    </Dialog>
  );
}

function NewSkillForm({
  kind,
  spaceId,
  onCreated,
}: {
  kind: 'skill' | 'goal';
  spaceId: string;
  onCreated: (skillId: string) => void;
}) {
  const createSkill = useCreateSkill();
  const createGoals = useCreateGoals();
  const create = kind === 'skill' ? createSkill : createGoals;
  const thisYear = new Date().getFullYear();
  const [forThisYear, setForThisYear] = useState(true);
  const texts =
    kind === 'skill'
      ? skillsText
      : {
          ...skillsText,
          newTitle: goalsText.newTitle,
          newIntro: goalsText.newIntro,
          namePlaceholder: goalsText.namePlaceholder,
        };
  const [title, setTitle] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (title.trim() === '') return;
    try {
      if (kind === 'skill') {
        onCreated(await createSkill.mutateAsync({ spaceId, title }));
      } else {
        const year = forThisYear ? thisYear : null;
        const [id] = await createGoals.mutateAsync({ titles: [title], year, spaceId });
        if (id) onCreated(id);
      }
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{texts.newTitle}</DialogTitle>
        <DialogDescription>{texts.newIntro}</DialogDescription>
      </DialogHeader>
      <FormField label={skillsText.name} htmlFor={`new-${kind}-name`}>
        <Input
          id={`new-${kind}-name`}
          autoFocus
          required
          maxLength={300}
          placeholder={texts.namePlaceholder}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </FormField>
      {kind === 'goal' && (
        <div className="flex gap-3">
          <Checkbox
            id="new-goal-year"
            className="mt-0.5"
            checked={forThisYear}
            aria-describedby="new-goal-year-hint"
            onChange={(event) => setForThisYear(event.target.checked)}
          />
          <div className="flex flex-col gap-0.5">
            <label htmlFor="new-goal-year" className="font-extrabold">
              {goalsText.forYear(thisYear)}
            </label>
            <p id="new-goal-year-hint" className="text-sm text-muted-foreground">
              {goalsText.forYearHint(thisYear)}
            </p>
          </div>
        </div>
      )}
      {create.isError && <Problem>{describeError(create.error)}</Problem>}
      <DialogFooter>
        <Button type="submit" disabled={create.isPending || title.trim() === ''}>
          {create.isPending ? skillsText.creating : skillsText.create}
        </Button>
      </DialogFooter>
    </form>
  );
}
