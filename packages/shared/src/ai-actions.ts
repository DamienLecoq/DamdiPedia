import { z } from 'zod';
import {
  ACTION_PERIODS,
  AI_ACTION_OUTPUTS,
  type ActionPeriod,
  MEMORY_MODES,
  MEMORY_QUESTION_MAX,
  type AiActionOutput,
  type MemoryMode,
} from './memory';

/**
 * Custom AI actions (spec 8.11, annex A6, step 7): a button the user makes, a name and an
 * instruction, on the entries of a type, of a space, or on all of them. The Memory runs it,
 * focused on the entry, from the base only or with general knowledge too; its answer shows on the
 * entry with its citations. The app gives some actions of its own (Résumer…), shown until changed:
 * changing one stores it with its `builtin` key, removing one hides it.
 */

export const AI_ACTION_LIMITS = { name: 60, instruction: MEMORY_QUESTION_MAX } as const;

export const BUILTIN_ACTIONS = ['summarize', 'revision_sheet', 'month_review'] as const;
export type BuiltinAction = (typeof BUILTIN_ACTIONS)[number];

/** An action runs on an entry, or on a whole space over a period (lot 3). */
export const AI_ACTION_TARGETS = ['entry', 'space'] as const;
export type AiActionTarget = (typeof AI_ACTION_TARGETS)[number];

export interface AiAction {
  /** For an action of the app never changed: `builtin:<key>`, no row behind it. */
  id: string;
  name: string;
  icon: string | null;
  instruction: string;
  /** On entries (of this type, in this space, or all), or on a space (this one, or any). */
  target: AiActionTarget;
  type_id: string | null;
  space_id: string | null;
  /** On a space: the last days it reads; null for all of it. */
  period_days: ActionPeriod | null;
  knowledge: MemoryMode;
  output: AiActionOutput;
  /** A new entry's type; null: the entry's own, or one of its space (`resultTypeFor`). */
  result_type_id: string | null;
  builtin: BuiltinAction | null;
  hidden: boolean;
  position: number;
}

/** What the user sets of an action. */
export const aiActionDraftSchema = z
  .object({
    name: z.string().trim().min(1).max(AI_ACTION_LIMITS.name),
    instruction: z.string().trim().min(1).max(AI_ACTION_LIMITS.instruction),
    target: z.enum(AI_ACTION_TARGETS),
    type_id: z.uuid().nullable(),
    space_id: z.uuid().nullable(),
    period_days: z.union(ACTION_PERIODS.map((days) => z.literal(days))).nullable(),
    knowledge: z.enum(MEMORY_MODES),
    output: z.enum(AI_ACTION_OUTPUTS),
    result_type_id: z.uuid().nullable(),
  })
  .refine((draft) => draft.type_id === null || draft.space_id === null, {
    message: 'a type or a space, not both',
    path: ['space_id'],
  })
  .refine((draft) => draft.output === 'new_entry' || draft.result_type_id === null, {
    message: 'a type for a new entry only',
    path: ['result_type_id'],
  })
  .refine(
    (draft) =>
      draft.target === 'entry'
        ? draft.period_days === null
        : draft.type_id === null && draft.output !== 'proposals',
    { message: 'a period for a space only; no type nor proposals on a space', path: ['target'] },
  );
export type AiActionDraft = z.infer<typeof aiActionDraftSchema>;

const BUILTIN_PREFIX = 'builtin:';

/** The actions the app gives, as they are until changed; those of later lots come with them. */
const GIVEN: ReadonlyArray<
  Omit<AiAction, 'id' | 'hidden' | 'position'> & { builtin: BuiltinAction }
> = [
  {
    builtin: 'summarize',
    name: 'Résumer',
    icon: null,
    instruction:
      'Résume cette fiche en quelques points : ce qu’elle dit, et ce que ses liens et ses séances y ajoutent.',
    target: 'entry',
    type_id: null,
    space_id: null,
    period_days: null,
    knowledge: 'base',
    output: 'answer',
    result_type_id: null,
  },
  {
    builtin: 'revision_sheet',
    name: 'Fiche de révision',
    icon: null,
    instruction:
      'Fais une fiche de révision de cette fiche : l’essentiel à retenir en quelques points, puis 5 questions pour te tester, chacune suivie de sa réponse.',
    target: 'entry',
    type_id: null,
    space_id: null,
    period_days: null,
    knowledge: 'base',
    output: 'new_entry',
    result_type_id: null,
  },
  {
    builtin: 'month_review',
    name: 'Bilan du mois',
    icon: null,
    instruction:
      'Fais le bilan de ces 30 derniers jours dans cet espace : ce que j’ai fait (séances, temps passé), ce qui a progressé, ce qui bloque encore, et la prochaine chose à travailler.',
    target: 'space',
    type_id: null,
    space_id: null,
    period_days: 30,
    knowledge: 'base',
    output: 'answer',
    result_type_id: null,
  },
];

export function isGivenActionId(id: string): boolean {
  return id.startsWith(BUILTIN_PREFIX);
}

/**
 * The actions to offer, in order: the app's own first, as stored if changed and unless hidden,
 * then the user's.
 */
export function shownActions(stored: readonly AiAction[]): AiAction[] {
  const given = GIVEN.flatMap((action, index): AiAction[] => {
    const changed = stored.find((one) => one.builtin === action.builtin);
    if (changed) return changed.hidden ? [] : [changed];
    return [
      { ...action, id: `${BUILTIN_PREFIX}${action.builtin}`, hidden: false, position: index },
    ];
  });
  const own = stored
    .filter((action) => action.builtin === null)
    .sort((a, b) => a.position - b.position);
  return [...given, ...own];
}

/** Whether an action is offered on an entry: of its type, in one of its spaces, or on any. */
export function actionAppliesTo(
  action: Pick<AiAction, 'target' | 'type_id' | 'space_id'>,
  entry: { type_id: string; space_ids: readonly string[] },
): boolean {
  if (action.target !== 'entry') return false;
  if (action.type_id !== null) return action.type_id === entry.type_id;
  if (action.space_id !== null) return entry.space_ids.includes(action.space_id);
  return true;
}

/** The title of the entry an action creates: « Fiche de révision : Les kana ». */
export function actionEntryTitle(actionName: string, entryTitle: string): string {
  return `${actionName} : ${entryTitle}`.slice(0, 200);
}

/**
 * The type of the entry an action creates: the action's, else the entry's own when it is a type of
 * the user, else one proposed in the entry's space, else any type of the user; null when there is
 * none (only system types).
 */
export function resultTypeFor(
  action: Pick<AiAction, 'result_type_id'>,
  entry: { type_id: string; space_ids: readonly string[] },
  types: ReadonlyArray<{ id: string; system_kind: string | null; space_ids?: readonly string[] }>,
): string | null {
  const own = types.filter((type) => type.system_kind === null);
  if (action.result_type_id !== null && own.some((type) => type.id === action.result_type_id)) {
    return action.result_type_id;
  }
  if (own.some((type) => type.id === entry.type_id)) return entry.type_id;
  const inSpace = own.find((type) =>
    (type.space_ids ?? []).some((id) => entry.space_ids.includes(id)),
  );
  return inSpace?.id ?? own[0]?.id ?? null;
}

/** Whether an action is offered on a space: on this one, or on any space. */
export function spaceActionAppliesTo(
  action: Pick<AiAction, 'target' | 'space_id'>,
  spaceId: string,
): boolean {
  return action.target === 'space' && (action.space_id === null || action.space_id === spaceId);
}
