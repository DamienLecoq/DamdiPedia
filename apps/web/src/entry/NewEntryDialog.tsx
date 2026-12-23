import { docBlocks } from '@damdipedia/shared';
import type { EntryType } from '@damdipedia/shared';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { FormField, LoadError, Loading, Problem, TypeIcon } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useCreateEntry, useCreateType, useTypes, useTypeSpaces } from '@/data/queries';
import { DEFAULT_TYPE_ICON } from '@/lib/type-icons';
import { entriesText } from '@/texts/entries';
import { describeError } from '@/texts/errors';
import { typesText } from '@/texts/types';

export interface EntryPageState {
  focusTitle?: boolean;
}

export function NewEntryDialog({
  spaceId,
  open,
  onOpenChange,
}: {
  spaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <TypePicker spaceId={spaceId} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function TypeChoices({
  label,
  types,
  disabled,
  onPick,
}: {
  label?: string;
  types: EntryType[];
  disabled: boolean;
  onPick: (typeId: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {label && (
        <p className="text-xs font-extrabold tracking-[0.8px] text-muted-foreground uppercase">
          {label}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {types.map((type) => {
          return (
            <li key={type.id}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onPick(type.id)}
                className="flex min-h-14 w-full items-center gap-3 rounded-xl border-2 border-border-strong px-4 text-left hover:border-primary hover:bg-accent disabled:opacity-60"
              >
                <TypeIcon icon={type.icon} className="size-5 text-sidebar-foreground" />
                <span className="flex-1 text-base font-extrabold">{type.name}</span>
                <span className="text-sm text-muted-foreground">
                  {typesText.itemCount(type.fields.length + docBlocks(type.template).length)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function TypePicker({ spaceId, onDone }: { spaceId: string; onDone: () => void }) {
  const navigate = useNavigate();
  const types = useTypes();
  const typeSpaces = useTypeSpaces();
  const createEntry = useCreateEntry();
  const createType = useCreateType();
  const [showNewType, setShowNewType] = useState(false);
  const [typeName, setTypeName] = useState('');

  if (types.isPending || typeSpaces.isPending) return <Loading />;
  if (types.isError) return <LoadError error={types.error} onRetry={() => void types.refetch()} />;
  if (typeSpaces.isError) {
    return <LoadError error={typeSpaces.error} onRetry={() => void typeSpaces.refetch()} />;
  }

  const userTypes = types.data.filter((type) => type.system_kind === null);
  const proposedIds = new Set(
    typeSpaces.data.filter((link) => link.space_id === spaceId).map((link) => link.type_id),
  );
  const proposed = userTypes.filter((type) => proposedIds.has(type.id));
  const others = userTypes.filter((type) => !proposedIds.has(type.id));
  const busy = createEntry.isPending || createType.isPending;
  const error = createEntry.error ?? createType.error;

  async function start(typeId: string) {
    try {
      const id = await createEntry.mutateAsync({ typeId, spaceIds: [spaceId] });
      onDone();
      const state: EntryPageState = { focusTitle: true };
      await navigate(`/fiches/${id}`, { state });
    } catch {
      // Shown below from the mutation state.
    }
  }

  async function createTypeAndStart(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!typeName.trim()) return;
    try {
      const type = await createType.mutateAsync({
        name: typeName.trim(),
        icon: DEFAULT_TYPE_ICON,
        fields: [],
      });
      await start(type.id);
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{entriesText.pickTitle}</DialogTitle>
        <DialogDescription>
          {userTypes.length > 0 ? entriesText.pickIntro : entriesText.firstTypeIntro}
        </DialogDescription>
      </DialogHeader>

      {proposed.length > 0 && (
        <TypeChoices
          label={entriesText.proposedHere}
          types={proposed}
          disabled={busy}
          onPick={(id) => void start(id)}
        />
      )}
      {others.length > 0 && (
        <TypeChoices
          label={proposed.length > 0 ? entriesText.otherTypes : undefined}
          types={others}
          disabled={busy}
          onPick={(id) => void start(id)}
        />
      )}

      {userTypes.length === 0 || showNewType ? (
        <form className="flex flex-col gap-4" onSubmit={(event) => void createTypeAndStart(event)}>
          <FormField label={entriesText.newTypeName} htmlFor="new-type-name">
            <Input
              id="new-type-name"
              autoFocus
              required
              maxLength={60}
              placeholder={typesText.namePlaceholder}
              value={typeName}
              onChange={(event) => setTypeName(event.target.value)}
            />
          </FormField>
          <Button type="submit" className="self-end" disabled={!typeName.trim() || busy}>
            {busy ? entriesText.creating : entriesText.createTypeAndEntry}
          </Button>
        </form>
      ) : (
        <Button variant="link" className="self-start" onClick={() => setShowNewType(true)}>
          {entriesText.newTypeInline}
        </Button>
      )}

      {error && <Problem>{describeError(error)}</Problem>}
    </div>
  );
}
