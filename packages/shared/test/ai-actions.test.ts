import { describe, expect, it } from 'vitest';
import {
  actionAppliesTo,
  aiActionDraftSchema,
  isGivenActionId,
  shownActions,
  type AiAction,
} from '../src/ai-actions';

const TYPE = '00000000-0000-4000-8000-000000000001';
const SPACE = '00000000-0000-4000-8000-000000000002';

function action(change: Partial<AiAction>): AiAction {
  return {
    id: `id-${String(change.position ?? 1)}-${change.name ?? ''}`,
    name: 'Fiche mémo',
    icon: null,
    instruction: 'Fais une fiche mémo.',
    type_id: null,
    space_id: null,
    knowledge: 'base',
    output: 'answer',
    builtin: null,
    hidden: false,
    position: 1,
    ...change,
  };
}

describe('custom AI actions (spec 8.11)', () => {
  it('shows the app’s « Résumer » first until changed, then the user’s in order', () => {
    const shown = shownActions([]);
    expect(shown.map((one) => one.name)).toEqual(['Résumer']);
    expect(isGivenActionId(shown[0]?.id ?? '')).toBe(true);

    const later = action({ name: 'B', position: 2 });
    const sooner = action({ name: 'A', position: 1 });
    const changed = action({ name: 'Résumé court', builtin: 'summarize', position: 0 });
    expect(shownActions([later, changed, sooner]).map((one) => one.name)).toEqual([
      'Résumé court',
      'A',
      'B',
    ]);
    // Removed: hidden, not given again.
    expect(shownActions([{ ...changed, hidden: true }, sooner]).map((one) => one.name)).toEqual([
      'A',
    ]);
  });

  it('offers an action on the entries of its type, of its space, or on all', () => {
    const entry = { type_id: TYPE, space_ids: [SPACE] };
    expect(actionAppliesTo(action({}), entry)).toBe(true);
    expect(actionAppliesTo(action({ type_id: TYPE }), entry)).toBe(true);
    expect(actionAppliesTo(action({ type_id: SPACE }), entry)).toBe(false);
    expect(actionAppliesTo(action({ space_id: SPACE }), entry)).toBe(true);
    expect(actionAppliesTo(action({ space_id: SPACE }), { type_id: TYPE, space_ids: [] })).toBe(
      false,
    );
  });

  it('wants a name and an instruction, on a type or a space but not both', () => {
    const draft = {
      name: ' Mémo ',
      instruction: 'Fais-en un mémo.',
      type_id: TYPE,
      space_id: null,
      knowledge: 'base_general',
    };
    expect(aiActionDraftSchema.parse(draft).name).toBe('Mémo');
    expect(aiActionDraftSchema.safeParse({ ...draft, name: ' ' }).success).toBe(false);
    expect(aiActionDraftSchema.safeParse({ ...draft, instruction: '' }).success).toBe(false);
    expect(aiActionDraftSchema.safeParse({ ...draft, space_id: SPACE }).success).toBe(false);
  });
});
