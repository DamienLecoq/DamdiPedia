import {
  ACTION_PERIODS,
  aiActionDraftSchema,
  type ActionPeriod,
  AI_ACTION_LIMITS,
  type AiAction,
  type AiActionDraft,
  type AiActionOutput,
  type EntryType,
  type MemoryMode,
  type Space,
} from '@damdipedia/shared';
import { Ellipsis, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Card, CardTitle, FormField, LoadError, Loading, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { NativeSelect, Textarea } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useActions, useRemoveAction, useSaveAction, useSpaces, useTypes } from '@/data/queries';
import { actionsText } from '@/texts/actions';
import { describeError } from '@/texts/errors';

/** Réglages → Actions IA (spec 8.11): the actions offered on entries, the app's and the user's. */
export function ActionsCard() {
  const actions = useActions();
  const types = useTypes();
  const spaces = useSpaces();
  const save = useSaveAction();
  const remove = useRemoveAction();
  const [editing, setEditing] = useState<AiAction | 'new' | null>(null);

  const failed = actions.isError ? actions : types.isError ? types : spaces.isError ? spaces : null;
  const userTypes = (types.data ?? []).filter((type) => type.system_kind === null);
  const openSpaces = (spaces.data ?? []).filter((space) => space.archived_at === null);

  return (
    <Card labelledBy="actions-ia">
      <CardTitle id="actions-ia">{actionsText.title}</CardTitle>
      <p className="text-muted-foreground">{actionsText.intro}</p>
      {failed && <LoadError error={failed.error} onRetry={() => void failed.refetch()} />}
      {!failed && (!actions.isSuccess || !types.isSuccess || !spaces.isSuccess) && <Loading />}
      {actions.isSuccess && types.isSuccess && spaces.isSuccess && (
        <>
          {actions.data.length === 0 ? (
            <p className="text-muted-foreground">{actionsText.none}</p>
          ) : (
            <ul className="flex flex-col divide-y-2 divide-border">
              {actions.data.map((action) => (
                <li key={action.id} className="flex items-center gap-3 py-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate font-extrabold">
                      {action.name}
                      {action.builtin !== null && (
                        <span className="ml-2 text-sm font-bold text-muted-foreground">
                          {actionsText.given}
                        </span>
                      )}
                    </span>
                    <span className="truncate text-sm text-muted-foreground">
                      {scopeText(action, types.data, spaces.data)}
                    </span>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="size-9 shrink-0 px-0"
                        aria-label={actionsText.menu(action.name)}
                      >
                        <Ellipsis aria-hidden="true" className="size-5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setEditing(action)}>
                        <Pencil aria-hidden="true" />
                        {actionsText.edit}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => remove.mutate(action)}>
                        <Trash2 aria-hidden="true" />
                        {actionsText.remove}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              ))}
            </ul>
          )}
          {remove.isError && <Problem>{describeError(remove.error)}</Problem>}
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => {
              save.reset();
              setEditing('new');
            }}
          >
            <Plus aria-hidden="true" className="size-5" />
            {actionsText.add}
          </Button>
        </>
      )}
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          {/* Mounted while open: each opening starts from the action as it is. */}
          {editing !== null && (
            <ActionForm
              initial={editing === 'new' ? null : editing}
              types={userTypes}
              spaces={openSpaces}
              pending={save.isPending}
              error={save.isError ? save.error : null}
              onSave={(draft) => {
                const action = editing === 'new' ? null : editing;
                save.mutate(
                  {
                    id: action && action.builtin === null ? action.id : null,
                    builtin: action?.builtin ?? null,
                    draft,
                  },
                  { onSuccess: () => setEditing(null) },
                );
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function scopeText(action: AiAction, types: EntryType[], spaces: Space[]): string {
  const spaceName = spaces.find((space) => space.id === action.space_id)?.name ?? '?';
  const scope =
    action.target === 'space'
      ? `${action.space_id === null ? actionsText.everySpace : actionsText.wholeSpace(spaceName)} · ${actionsText.periods[action.period_days ?? 'all'].toLowerCase()}`
      : action.type_id !== null
        ? actionsText.ofType(types.find((type) => type.id === action.type_id)?.name ?? '?')
        : action.space_id !== null
          ? actionsText.inSpace(spaceName)
          : actionsText.everyEntry;
  const gives =
    action.output === 'new_entry'
      ? actionsText.createsEntry
      : action.output === 'proposals'
        ? actionsText.proposesChanges
        : null;
  return gives ? `${scope} · ${gives}` : scope;
}

/**
 * The one select for where an action applies: "" (every entry), "type:<id>", "space:<id>" (the
 * entries of a space), "whole:" (any space) or "whole:<id>" (that space).
 */
function scopeOf(draft: Pick<AiActionDraft, 'target' | 'type_id' | 'space_id'>): string {
  if (draft.target === 'space') return `whole:${draft.space_id ?? ''}`;
  if (draft.type_id !== null) return `type:${draft.type_id}`;
  if (draft.space_id !== null) return `space:${draft.space_id}`;
  return '';
}

function ActionForm({
  initial,
  types,
  spaces,
  pending,
  error,
  onSave,
}: {
  initial: AiAction | null;
  types: EntryType[];
  spaces: Space[];
  pending: boolean;
  error: unknown;
  onSave: (draft: AiActionDraft) => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [instruction, setInstruction] = useState(initial?.instruction ?? '');
  const [scope, setScope] = useState(initial ? scopeOf(initial) : '');
  const [knowledge, setKnowledge] = useState<MemoryMode>(initial?.knowledge ?? 'base');
  const [output, setOutput] = useState<AiActionOutput>(initial?.output ?? 'answer');
  const [resultType, setResultType] = useState(initial?.result_type_id ?? '');
  const [period, setPeriod] = useState<ActionPeriod | null>(initial ? initial.period_days : 30);
  const whole = scope.startsWith('whole:');
  // On a space there is no entry to change: proposals become an answer.
  const shownOutput: AiActionOutput = whole && output === 'proposals' ? 'answer' : output;
  const draft = aiActionDraftSchema.safeParse({
    name,
    instruction,
    target: whole ? 'space' : 'entry',
    type_id: scope.startsWith('type:') ? scope.slice(5) : null,
    space_id: scope.startsWith('space:')
      ? scope.slice(6)
      : whole && scope.length > 6
        ? scope.slice(6)
        : null,
    period_days: whole ? period : null,
    knowledge,
    output: shownOutput,
    result_type_id: shownOutput === 'new_entry' && resultType !== '' ? resultType : null,
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft.success) onSave(draft.data);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{initial ? actionsText.editTitle : actionsText.newTitle}</DialogTitle>
      </DialogHeader>
      <FormField label={actionsText.name} htmlFor="action-name">
        <Input
          id="action-name"
          value={name}
          maxLength={AI_ACTION_LIMITS.name}
          placeholder={actionsText.namePlaceholder}
          onChange={(event) => setName(event.target.value)}
        />
      </FormField>
      <FormField label={actionsText.instruction} htmlFor="action-instruction">
        <Textarea
          id="action-instruction"
          rows={4}
          value={instruction}
          maxLength={AI_ACTION_LIMITS.instruction}
          placeholder={actionsText.instructionPlaceholder}
          onChange={(event) => setInstruction(event.target.value)}
        />
      </FormField>
      <FormField label={actionsText.scope} htmlFor="action-scope">
        <NativeSelect
          id="action-scope"
          value={scope}
          onChange={(event) => setScope(event.target.value)}
        >
          <option value="">{actionsText.everyEntry}</option>
          {types.length > 0 && (
            <optgroup label={actionsText.typesGroup}>
              {types.map((type) => (
                <option key={type.id} value={`type:${type.id}`}>
                  {actionsText.ofType(type.name)}
                </option>
              ))}
            </optgroup>
          )}
          {spaces.length > 0 && (
            <optgroup label={actionsText.spacesGroup}>
              {spaces.map((space) => (
                <option key={space.id} value={`space:${space.id}`}>
                  {actionsText.inSpace(space.name)}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label={actionsText.wholeGroup}>
            <option value="whole:">{actionsText.everySpace}</option>
            {spaces.map((space) => (
              <option key={space.id} value={`whole:${space.id}`}>
                {actionsText.wholeSpace(space.name)}
              </option>
            ))}
          </optgroup>
        </NativeSelect>
      </FormField>
      {whole && (
        <FormField label={actionsText.period} htmlFor="action-period">
          <NativeSelect
            id="action-period"
            value={period === null ? 'all' : String(period)}
            onChange={(event) =>
              setPeriod(ACTION_PERIODS.find((days) => String(days) === event.target.value) ?? null)
            }
          >
            {ACTION_PERIODS.map((days) => (
              <option key={days} value={String(days)}>
                {actionsText.periods[days]}
              </option>
            ))}
            <option value="all">{actionsText.periods.all}</option>
          </NativeSelect>
        </FormField>
      )}
      <FormField label={actionsText.knowledge} htmlFor="action-knowledge">
        <NativeSelect
          id="action-knowledge"
          value={knowledge}
          onChange={(event) =>
            setKnowledge(event.target.value === 'base' ? 'base' : 'base_general')
          }
        >
          <option value="base">{actionsText.knowledgeBase}</option>
          <option value="base_general">{actionsText.knowledgeGeneral}</option>
        </NativeSelect>
      </FormField>
      <FormField label={actionsText.output} htmlFor="action-output">
        <NativeSelect
          id="action-output"
          value={shownOutput}
          onChange={(event) =>
            setOutput(
              event.target.value === 'new_entry' || event.target.value === 'proposals'
                ? event.target.value
                : 'answer',
            )
          }
        >
          <option value="answer">{actionsText.outputAnswer}</option>
          <option value="new_entry">{actionsText.outputNewEntry}</option>
          {!whole && <option value="proposals">{actionsText.outputProposals}</option>}
        </NativeSelect>
      </FormField>
      {shownOutput === 'new_entry' && (
        <FormField label={actionsText.resultType} htmlFor="action-result-type">
          <NativeSelect
            id="action-result-type"
            value={resultType}
            onChange={(event) => setResultType(event.target.value)}
          >
            <option value="">{actionsText.resultTypeAuto}</option>
            {types.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}
      {error !== null && <Problem>{describeError(error)}</Problem>}
      <DialogFooter>
        <Button type="submit" disabled={!draft.success || pending}>
          {actionsText.save}
        </Button>
      </DialogFooter>
    </form>
  );
}
