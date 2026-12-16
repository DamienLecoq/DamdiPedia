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
import { useCreateSkill } from '@/data/queries';
import { describeError } from '@/texts/errors';
import { skillsText } from '@/texts/skills';

/** « Nouvelle compétence »: its name, then it opens in its panel. */
export function NewSkillDialog({
  spaceId,
  open,
  onOpenChange,
  onCreated,
}: {
  spaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (skillId: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* Mounted while open: each opening starts afresh. */}
        <NewSkillForm spaceId={spaceId} onCreated={onCreated} />
      </DialogContent>
    </Dialog>
  );
}

function NewSkillForm({
  spaceId,
  onCreated,
}: {
  spaceId: string;
  onCreated: (skillId: string) => void;
}) {
  const create = useCreateSkill();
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
        <DialogTitle>{skillsText.newTitle}</DialogTitle>
        <DialogDescription>{skillsText.newIntro}</DialogDescription>
      </DialogHeader>
      <FormField label={skillsText.name} htmlFor="new-skill-name">
        <Input
          id="new-skill-name"
          autoFocus
          required
          maxLength={300}
          placeholder={skillsText.namePlaceholder}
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
