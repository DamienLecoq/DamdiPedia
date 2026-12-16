import { useState, type FormEvent } from 'react';
import { FormField, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useCreateGoal, useCreateSkill } from '@/data/queries';
import { describeError } from '@/texts/errors';
import { goalsText, skillsText } from '@/texts/skills';

/**
 * « Nouvelle compétence » or « Nouvel objectif »: its name, then the skill opens in its panel, the
 * goal on its page.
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
  const createGoal = useCreateGoal();
  const create = kind === 'skill' ? createSkill : createGoal;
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
      onCreated(await create.mutateAsync({ spaceId, title }));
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
      {create.isError && <Problem>{describeError(create.error)}</Problem>}
      <DialogFooter>
        <Button type="submit" disabled={create.isPending || title.trim() === ''}>
          {create.isPending ? skillsText.creating : skillsText.create}
        </Button>
      </DialogFooter>
    </form>
  );
}
