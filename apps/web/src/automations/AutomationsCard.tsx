import {
  automationDraftSchema,
  automationFields,
  type Automation,
  type AutomationDraft,
  type AutomationValue,
  type EntryType,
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
import { NativeSelect } from '@/components/ui/form-controls';
import { choiceLabel, describeRule } from './describe';
import { useAutomations, useRemoveAutomation, useSaveAutomation, useTypes } from '@/data/queries';
import { automationsText } from '@/texts/automations';
import { describeError } from '@/texts/errors';

/** The types a rule can be on: the user's and skills, with a field that holds a choice. */
function ruleTypes(types: EntryType[]): EntryType[] {
  return types.filter(
    (type) =>
      (type.system_kind === null || type.system_kind === 'skill') &&
      automationFields(type).length > 0,
  );
}

/** Réglages → Automatisations (spec 8.11): the rules that change a field by themselves. */
export function AutomationsCard() {
  const rules = useAutomations();
  const types = useTypes();
  const save = useSaveAutomation();
  const remove = useRemoveAutomation();
  const [editing, setEditing] = useState<Automation | 'new' | null>(null);

  const failed = rules.isError ? rules : types.isError ? types : null;
  const choices = ruleTypes(types.data ?? []);

  return (
    <Card labelledBy="automatisations">
      <CardTitle id="automatisations">{automationsText.title}</CardTitle>
      <p className="text-muted-foreground">{automationsText.intro}</p>
      {failed && <LoadError error={failed.error} onRetry={() => void failed.refetch()} />}
      {!failed && (!rules.isSuccess || !types.isSuccess) && <Loading />}
      {rules.isSuccess && types.isSuccess && (
        <>
          {rules.data.length === 0 ? (
            <p className="text-muted-foreground">{automationsText.none}</p>
          ) : (
            <ul className="flex flex-col divide-y-2 divide-border">
              {rules.data.map((rule) => {
                const type = types.data.find((one) => one.id === rule.type_id);
                const { title, effect } = describeRule(rule, type?.name ?? '?', type);
                return (
                  <li key={rule.id} className="flex items-center gap-3 py-3">
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="font-extrabold">
                        {title}
                        {rule.builtin !== null && (
                          <span className="ml-2 text-sm font-bold text-muted-foreground">
                            {automationsText.given}
                          </span>
                        )}
                      </span>
                      <span className="text-sm text-muted-foreground">{effect}</span>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="size-9 shrink-0 px-0"
                          aria-label={automationsText.menu(title)}
                        >
                          <Ellipsis aria-hidden="true" className="size-5" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onSelect={() => {
                            save.reset();
                            setEditing(rule);
                          }}
                        >
                          <Pencil aria-hidden="true" />
                          {automationsText.edit}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => remove.mutate(rule)}>
                          <Trash2 aria-hidden="true" />
                          {automationsText.remove}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </li>
                );
              })}
            </ul>
          )}
          {remove.isError && <Problem>{describeError(remove.error)}</Problem>}
          {choices.length === 0 ? (
            <p className="text-muted-foreground">{automationsText.noType}</p>
          ) : (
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
              {automationsText.add}
            </Button>
          )}
        </>
      )}
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          {/* Mounted while open: each opening starts from the rule as it is. */}
          {editing !== null && (
            <AutomationForm
              initial={editing === 'new' ? null : editing}
              types={choices}
              pending={save.isPending}
              error={save.isError ? save.error : null}
              onSave={(draft) => {
                const rule = editing === 'new' ? null : editing;
                save.mutate(
                  {
                    id: rule && rule.builtin === null ? rule.id : null,
                    builtin: rule?.builtin ?? null,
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

// A field and a value in one select: "<key>=<value as JSON>".
function pairOf(key: string, value: AutomationValue | null): string {
  return `${key}=${JSON.stringify(value)}`;
}

function readPair(pair: string): { key: string; value: AutomationValue | null } | null {
  const at = pair.indexOf('=');
  if (at < 1) return null;
  const value: unknown = JSON.parse(pair.slice(at + 1));
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? { key: pair.slice(0, at), value }
    : value === null
      ? { key: pair.slice(0, at), value: null }
      : null;
}

const WORKED_ON = 'worked_on';
const ANY = '';
// Values a rule kept that the select cannot show one by one (more than one).
const KEPT = 'kept';

function AutomationForm({
  initial,
  types,
  pending,
  error,
  onSave,
}: {
  initial: Automation | null;
  types: EntryType[];
  pending: boolean;
  error: unknown;
  onSave: (draft: AutomationDraft) => void;
}) {
  const [typeId, setTypeId] = useState(initial?.type_id ?? types[0]?.id ?? '');
  const [when, setWhen] = useState(
    initial && initial.trigger === 'field_set' && initial.when_field !== null
      ? pairOf(initial.when_field, initial.when_value)
      : WORKED_ON,
  );
  const [then, setThen] = useState(initial ? pairOf(initial.field, initial.value) : '');
  const [only, setOnly] = useState(
    initial?.only_from == null
      ? ANY
      : initial.only_from.length === 1
        ? JSON.stringify(initial.only_from[0])
        : KEPT,
  );

  const type = types.find((one) => one.id === typeId);
  const fields = type ? automationFields(type) : [];
  const watched = when === WORKED_ON ? null : readPair(when);
  const settable = fields.filter((field) => field.key !== watched?.key);
  const chosen = readPair(then);
  // The first value of the first field, until one is chosen.
  const target =
    chosen && settable.some((field) => field.key === chosen.key)
      ? chosen
      : settable[0]
        ? { key: settable[0].key, value: settable[0].choices[0]?.value ?? null }
        : null;
  const changed = settable.find((field) => field.key === target?.key);
  const fromChoices = changed
    ? [
        ...(changed.can_be_empty ? [null] : []),
        ...changed.choices.map((choice) => choice.value),
      ].filter((value) => value !== target?.value)
    : [];
  const keptOnly = initial?.only_from && initial.field === target?.key ? initial.only_from : null;
  const onlyFrom: (AutomationValue | null)[] | null =
    only === ANY
      ? null
      : only === KEPT
        ? keptOnly
        : fromChoices.some((value) => JSON.stringify(value) === only)
          ? [JSON.parse(only) as AutomationValue | null]
          : null;

  const draft = automationDraftSchema.safeParse({
    type_id: typeId,
    trigger: watched ? 'field_set' : 'worked_on',
    when_field: watched?.key ?? null,
    when_value: watched?.value ?? null,
    field: target?.key ?? '',
    value: target?.value ?? null,
    only_from: onlyFrom,
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft.success) onSave(draft.data);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{initial ? automationsText.editTitle : automationsText.newTitle}</DialogTitle>
      </DialogHeader>
      <FormField label={automationsText.type} htmlFor="automation-type">
        <NativeSelect
          id="automation-type"
          value={typeId}
          onChange={(event) => {
            setTypeId(event.target.value);
            setWhen(WORKED_ON);
            setThen('');
            setOnly(ANY);
          }}
        >
          {types.map((one) => (
            <option key={one.id} value={one.id}>
              {one.name}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField
        label={automationsText.when}
        htmlFor="automation-when"
        hint={when === WORKED_ON ? automationsText.workedOnHelp : undefined}
      >
        <NativeSelect
          id="automation-when"
          value={when}
          onChange={(event) => setWhen(event.target.value)}
        >
          <option value={WORKED_ON}>{automationsText.workedOn}</option>
          {fields.map((field) => (
            <optgroup key={field.key} label={field.label}>
              {field.choices.map((choice) => (
                <option key={String(choice.value)} value={pairOf(field.key, choice.value)}>
                  {automationsText.fieldBecomes(field.label, choice.label)}
                </option>
              ))}
            </optgroup>
          ))}
        </NativeSelect>
      </FormField>
      {target === null ? (
        <p className="text-muted-foreground">{automationsText.nothingToSet}</p>
      ) : (
        <>
          <FormField label={automationsText.then} htmlFor="automation-then">
            <NativeSelect
              id="automation-then"
              value={pairOf(target.key, target.value)}
              onChange={(event) => {
                setThen(event.target.value);
                setOnly(ANY);
              }}
            >
              {settable.map((field) => (
                <optgroup key={field.key} label={field.label}>
                  {field.choices.map((choice) => (
                    <option key={String(choice.value)} value={pairOf(field.key, choice.value)}>
                      {automationsText.fieldTakes(field.label, choice.label)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
          </FormField>
          {changed && (
            <FormField label={automationsText.onlyFrom(changed.label)} htmlFor="automation-only">
              <NativeSelect
                id="automation-only"
                value={only === KEPT && !keptOnly ? ANY : only}
                onChange={(event) => setOnly(event.target.value)}
              >
                <option value={ANY}>{automationsText.anyValue}</option>
                {keptOnly && keptOnly.length > 1 && (
                  <option value={KEPT}>
                    {automationsText.either(keptOnly.map((value) => choiceLabel(changed, value)))}
                  </option>
                )}
                {fromChoices.map((value) => (
                  <option key={JSON.stringify(value)} value={JSON.stringify(value)}>
                    {choiceLabel(changed, value)}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          )}
        </>
      )}
      {error !== null && <Problem>{describeError(error)}</Problem>}
      <DialogFooter>
        <Button type="submit" disabled={!draft.success || pending}>
          {automationsText.save}
        </Button>
      </DialogFooter>
    </form>
  );
}
