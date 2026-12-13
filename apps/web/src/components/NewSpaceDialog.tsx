import type { Space } from '@damdipedia/shared';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useCreateSpace, useSpaces } from '@/data/queries';
import { nextSpaceColor, type SpaceColor } from '@/lib/space-colors';
import { common } from '@/texts/common';
import { describeError } from '@/texts/errors';
import { spacesText } from '@/texts/spaces';
import { FormField, Problem } from './common';
import { ColorSwatches } from './pickers';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Textarea } from './ui/form-controls';
import { Input } from './ui/input';

export function NewSpaceDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the new space instead of opening it: the person stays where they are. */
  onCreated?: (space: Space) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* Mounted only while open: the form starts empty every time. */}
        <NewSpaceForm onDone={() => onOpenChange(false)} onCreated={onCreated} />
      </DialogContent>
    </Dialog>
  );
}

function NewSpaceForm({
  onDone,
  onCreated,
}: {
  onDone: () => void;
  onCreated: ((space: Space) => void) | undefined;
}) {
  const navigate = useNavigate();
  const spaces = useSpaces();
  const createSpace = useCreateSpace();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState<SpaceColor | null>(null);
  const chosenColor = color ?? nextSpaceColor((spaces.data ?? []).map((space) => space.color));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return;
    try {
      const space = await createSpace.mutateAsync({
        name: name.trim(),
        color: chosenColor,
        description: description.trim() || null,
      });
      onDone();
      if (onCreated) onCreated(space);
      else await navigate(`/espaces/${space.id}`);
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <form className="flex flex-col gap-5" onSubmit={(event) => void submit(event)}>
      <DialogHeader>
        <DialogTitle>{spacesText.newTitle}</DialogTitle>
        <DialogDescription>{spacesText.newIntro}</DialogDescription>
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

      {createSpace.isError && <Problem>{describeError(createSpace.error)}</Problem>}

      <DialogFooter>
        <Button type="submit" disabled={!name.trim() || createSpace.isPending}>
          {createSpace.isPending ? spacesText.creating : spacesText.create}
        </Button>
      </DialogFooter>
    </form>
  );
}
