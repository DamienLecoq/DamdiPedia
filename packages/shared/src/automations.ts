import { z } from 'zod';
import type { EntryType } from './model';
import { LEVEL_NAMES, SKILL_LEVELS } from './skills';

/**
 * Automations (spec 8.11, step 7 lot 4): rules « quand… alors… » on the entries of a type, that
 * the base runs whatever made the change (the app, the Librarian, Claude). A rule changes a field
 * that holds a choice (a select, a status, a checkbox, the level of a skill):
 * - when the entry is worked on: a session or a training links to it, or one of its things to
 *   know is checked;
 * - or when another of its fields takes a value.
 * It may change the field only when it holds given values (`only_from`): « de Pas commencé à En
 * cours ». A rule never notifies. The app gives one rule of its own, shown until changed.
 */

export const AUTOMATION_TRIGGERS = ['worked_on', 'field_set'] as const;
export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number];

export const BUILTIN_AUTOMATIONS = ['skill_started'] as const;
export type BuiltinAutomation = (typeof BUILTIN_AUTOMATIONS)[number];

/** What a field of a rule holds: an option's value, a checkbox, a level. */
export type AutomationValue = string | number | boolean;

export interface Automation {
  /** For the app's rule never changed: `builtin:<key>`, no row behind it. */
  id: string;
  /** The entries it applies to. */
  type_id: string;
  trigger: AutomationTrigger;
  /** For `field_set`: the field, and the value it takes. */
  when_field: string | null;
  when_value: AutomationValue | null;
  /** The field it changes, and the value it gives. */
  field: string;
  value: AutomationValue;
  /** Changes the field only when it holds one of these (null: empty); null: whatever it holds. */
  only_from: (AutomationValue | null)[] | null;
  builtin: BuiltinAutomation | null;
  hidden: boolean;
  position: number;
}

export const automationValueSchema = z.union([
  z.string().min(1).max(200),
  z.number().finite(),
  z.boolean(),
]);
const valueSchema = automationValueSchema;

/** What the user sets of a rule; `checkAutomation` checks it against its type. */
export const automationDraftSchema = z
  .object({
    type_id: z.uuid(),
    trigger: z.enum(AUTOMATION_TRIGGERS),
    when_field: z.string().min(1).max(40).nullable(),
    when_value: valueSchema.nullable(),
    field: z.string().min(1).max(40),
    value: valueSchema,
    only_from: z.array(valueSchema.nullable()).min(1).max(20).nullable(),
  })
  .refine(
    (draft) =>
      draft.trigger === 'field_set'
        ? draft.when_field !== null && draft.when_value !== null && draft.when_field !== draft.field
        : draft.when_field === null && draft.when_value === null,
    { message: 'a field and its value for field_set only, another than the one changed' },
  );
export type AutomationDraft = z.infer<typeof automationDraftSchema>;

/** A field a rule can read or change, with the values it can hold. */
export interface AutomationField {
  key: string;
  label: string;
  choices: { value: AutomationValue; label: string }[];
  /** Whether it can be empty (a select or a status); a checkbox or a level always holds one. */
  can_be_empty: boolean;
}

const LEVEL_KEY = 'level';

/** The fields of a type a rule can use, in their order. */
export function automationFields(
  type: Pick<EntryType, 'system_kind' | 'fields'>,
): AutomationField[] {
  // A skill's level, whatever its type says of it: every skill has one (spec 10.2).
  if (type.system_kind === 'skill') {
    return [
      {
        key: LEVEL_KEY,
        label: type.fields.find((def) => def.key === LEVEL_KEY)?.label ?? 'Niveau',
        choices: SKILL_LEVELS.map((level) => ({ value: level, label: LEVEL_NAMES[level] })),
        can_be_empty: false,
      },
    ];
  }
  return type.fields.flatMap((def): AutomationField[] => {
    if (def.kind === 'checkbox') {
      return [
        {
          key: def.key,
          label: def.label,
          choices: [
            { value: true, label: 'Coché' },
            { value: false, label: 'Pas coché' },
          ],
          can_be_empty: false,
        },
      ];
    }
    if ((def.kind === 'select' || def.kind === 'status') && def.options?.length) {
      return [
        {
          key: def.key,
          label: def.label,
          choices: def.options.map((option) => ({ value: option.value, label: option.label })),
          can_be_empty: true,
        },
      ];
    }
    return [];
  });
}

function hasChoice(field: AutomationField, value: AutomationValue | null): boolean {
  if (value === null) return field.can_be_empty;
  return field.choices.some((choice) => choice.value === value);
}

/** Whether a rule fits its type: fields a rule can use, values they can hold. */
export function checkAutomation(
  draft: AutomationDraft,
  type: Pick<EntryType, 'id' | 'system_kind' | 'fields'>,
): boolean {
  if (draft.type_id !== type.id) return false;
  const fields = automationFields(type);
  const changed = fields.find((field) => field.key === draft.field);
  if (!changed || !hasChoice(changed, draft.value)) return false;
  if (draft.only_from && !draft.only_from.every((value) => hasChoice(changed, value))) return false;
  if (draft.trigger === 'field_set') {
    const watched = fields.find((field) => field.key === draft.when_field);
    if (!watched || draft.when_value === null || !hasChoice(watched, draft.when_value))
      return false;
  }
  return true;
}

/**
 * What a field holds, as a rule reads it: a level is 0 until chosen, a checkbox unchecked until
 * checked, an empty select null.
 */
export function automationValueOf(
  type: Pick<EntryType, 'system_kind' | 'fields'>,
  fields: Record<string, unknown>,
  key: string,
): AutomationValue | null {
  const value = fields[key];
  if (type.system_kind === 'skill' && key === LEVEL_KEY) {
    return typeof value === 'number' ? value : 0;
  }
  if (type.fields.find((def) => def.key === key)?.kind === 'checkbox') return value === true;
  if (typeof value === 'string') return value === '' ? null : value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  return null;
}

export type AutomationEvent =
  { trigger: 'worked_on' } | { trigger: 'field_set'; before: Record<string, unknown> };

/**
 * The fields of an entry after the rules of its type ran for an event, or null when none changed
 * anything. The rules run in their order, each on what the ones before it left. The base does the
 * same (private.run_automations); the app's memory repo follows it.
 */
export function runAutomations(
  rules: readonly Automation[],
  type: Pick<EntryType, 'id' | 'system_kind' | 'fields'>,
  fields: Record<string, unknown>,
  event: AutomationEvent,
): Record<string, unknown> | null {
  let next = fields;
  for (const rule of rules) {
    if (rule.hidden || rule.type_id !== type.id || rule.trigger !== event.trigger) continue;
    if (event.trigger === 'field_set' && rule.when_field !== null) {
      const before = automationValueOf(type, event.before, rule.when_field);
      const after = automationValueOf(type, fields, rule.when_field);
      if (after !== rule.when_value || before === rule.when_value) continue;
    }
    const current = automationValueOf(type, next, rule.field);
    if (rule.only_from && !rule.only_from.includes(current)) continue;
    if (current === rule.value) continue;
    next = { ...next, [rule.field]: rule.value };
  }
  return next === fields ? null : next;
}

const BUILTIN_PREFIX = 'builtin:';

/**
 * The app's rules as they are until changed: a skill worked on for the first time goes from « Pas
 * commencé » to « En cours ». The base holds the same (private.run_automations).
 */
const GIVEN: ReadonlyArray<
  Omit<Automation, 'id' | 'type_id' | 'hidden' | 'position'> & { builtin: BuiltinAutomation }
> = [
  {
    builtin: 'skill_started',
    trigger: 'worked_on',
    when_field: null,
    when_value: null,
    field: LEVEL_KEY,
    value: 2,
    only_from: [0],
  },
];

export function isGivenAutomationId(id: string): boolean {
  return id.startsWith(BUILTIN_PREFIX);
}

/**
 * The rules that run and are shown, in order: the app's own first (on the skill type, as stored if
 * changed and unless hidden), then the user's.
 */
export function shownAutomations(
  stored: readonly Automation[],
  skillTypeId: string | null,
): Automation[] {
  const given = GIVEN.flatMap((rule, index): Automation[] => {
    const changed = stored.find((one) => one.builtin === rule.builtin);
    if (changed) return changed.hidden ? [] : [changed];
    if (skillTypeId === null) return [];
    return [
      {
        ...rule,
        only_from: rule.only_from && [...rule.only_from],
        id: `${BUILTIN_PREFIX}${rule.builtin}`,
        type_id: skillTypeId,
        hidden: false,
        position: index,
      },
    ];
  });
  const own = stored
    .filter((rule) => rule.builtin === null)
    .sort((a, b) => a.position - b.position);
  return [...given, ...own];
}
