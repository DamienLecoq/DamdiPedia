import { z } from 'zod';
import { MEMORY_MODES, MEMORY_QUESTION_MAX, type MemoryMode } from './memory';

/**
 * Custom AI actions (spec 8.11, annex A6, step 7): a button the user makes, a name and an
 * instruction, on the entries of a type, of a space, or on all of them. The Memory runs it,
 * focused on the entry, from the base only or with general knowledge too; its answer shows on the
 * entry with its citations. The app gives some actions of its own (Résumer…), shown until changed:
 * changing one stores it with its `builtin` key, removing one hides it.
 */

export const AI_ACTION_LIMITS = { name: 60, instruction: MEMORY_QUESTION_MAX } as const;

/** What an action gives: an answer shown (lot 1), a new entry or proposals (lot 2). */
export const AI_ACTION_OUTPUTS = ['answer', 'new_entry', 'proposals'] as const;
export type AiActionOutput = (typeof AI_ACTION_OUTPUTS)[number];

export const BUILTIN_ACTIONS = ['summarize', 'revision_sheet', 'month_review'] as const;
export type BuiltinAction = (typeof BUILTIN_ACTIONS)[number];

export interface AiAction {
  /** For an action of the app never changed: `builtin:<key>`, no row behind it. */
  id: string;
  name: string;
  icon: string | null;
  instruction: string;
  type_id: string | null;
  space_id: string | null;
  knowledge: MemoryMode;
  output: AiActionOutput;
  builtin: BuiltinAction | null;
  hidden: boolean;
  position: number;
}

/** What the user sets of an action. */
export const aiActionDraftSchema = z
  .object({
    name: z.string().trim().min(1).max(AI_ACTION_LIMITS.name),
    instruction: z.string().trim().min(1).max(AI_ACTION_LIMITS.instruction),
    type_id: z.uuid().nullable(),
    space_id: z.uuid().nullable(),
    knowledge: z.enum(MEMORY_MODES),
  })
  .refine((draft) => draft.type_id === null || draft.space_id === null, {
    message: 'a type or a space, not both',
    path: ['space_id'],
  });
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
    type_id: null,
    space_id: null,
    knowledge: 'base',
    output: 'answer',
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
  action: Pick<AiAction, 'type_id' | 'space_id'>,
  entry: { type_id: string; space_ids: readonly string[] },
): boolean {
  if (action.type_id !== null) return action.type_id === entry.type_id;
  if (action.space_id !== null) return entry.space_ids.includes(action.space_id);
  return true;
}
