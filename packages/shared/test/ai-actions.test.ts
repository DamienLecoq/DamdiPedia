import { describe, expect, it } from 'vitest';
import { answerPieces, answerToDoc } from '../src/content';
import {
  actionAppliesTo,
  actionEntryTitle,
  aiActionDraftSchema,
  resultTypeFor,
  spaceActionAppliesTo,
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
    target: 'entry',
    type_id: null,
    space_id: null,
    period_days: null,
    knowledge: 'base',
    output: 'answer',
    result_type_id: null,
    builtin: null,
    hidden: false,
    position: 1,
    ...change,
  };
}

describe('custom AI actions (spec 8.11)', () => {
  it('shows the app’s « Résumer » first until changed, then the user’s in order', () => {
    const shown = shownActions([]);
    expect(shown.map((one) => one.name)).toEqual(['Résumer', 'Fiche de révision', 'Bilan du mois']);
    expect(shown[2]).toMatchObject({ target: 'space', period_days: 30, space_id: null });
    expect(shown[1]).toMatchObject({ output: 'new_entry', knowledge: 'base' });
    expect(isGivenActionId(shown[0]?.id ?? '')).toBe(true);

    const later = action({ name: 'B', position: 2 });
    const sooner = action({ name: 'A', position: 1 });
    const changed = action({ name: 'Résumé court', builtin: 'summarize', position: 0 });
    expect(shownActions([later, changed, sooner]).map((one) => one.name)).toEqual([
      'Résumé court',
      'Fiche de révision',
      'Bilan du mois',
      'A',
      'B',
    ]);
    // Removed: hidden, not given again.
    expect(shownActions([{ ...changed, hidden: true }, sooner]).map((one) => one.name)).toEqual([
      'Fiche de révision',
      'Bilan du mois',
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
    // An action on a whole space is offered on spaces, not on entries.
    const review = action({ target: 'space', period_days: 30 });
    expect(actionAppliesTo(review, entry)).toBe(false);
    expect(spaceActionAppliesTo(review, SPACE)).toBe(true);
    expect(spaceActionAppliesTo({ ...review, space_id: SPACE }, TYPE)).toBe(false);
    expect(spaceActionAppliesTo(action({}), SPACE)).toBe(false);
  });

  it('wants a name and an instruction, on a type or a space but not both', () => {
    const draft = {
      name: ' Mémo ',
      instruction: 'Fais-en un mémo.',
      target: 'entry' as const,
      type_id: TYPE,
      space_id: null,
      period_days: null,
      knowledge: 'base_general',
      output: 'answer',
      result_type_id: null,
    };
    expect(aiActionDraftSchema.parse(draft).name).toBe('Mémo');
    expect(aiActionDraftSchema.safeParse({ ...draft, name: ' ' }).success).toBe(false);
    expect(aiActionDraftSchema.safeParse({ ...draft, instruction: '' }).success).toBe(false);
    expect(aiActionDraftSchema.safeParse({ ...draft, space_id: SPACE }).success).toBe(false);
    // A type for the entry it creates, only for an action that creates one.
    expect(aiActionDraftSchema.safeParse({ ...draft, result_type_id: TYPE }).success).toBe(false);
    expect(
      aiActionDraftSchema.safeParse({ ...draft, output: 'new_entry', result_type_id: TYPE })
        .success,
    ).toBe(true);
    // On a space: a period, no type, no proposals; on entries, no period.
    const onSpace = { ...draft, target: 'space' as const, type_id: null, period_days: 30 as const };
    expect(aiActionDraftSchema.safeParse(onSpace).success).toBe(true);
    expect(aiActionDraftSchema.safeParse({ ...onSpace, type_id: TYPE }).success).toBe(false);
    expect(aiActionDraftSchema.safeParse({ ...onSpace, output: 'proposals' }).success).toBe(false);
    expect(aiActionDraftSchema.safeParse({ ...draft, period_days: 7 }).success).toBe(false);
  });

  it('chooses the type of the entry an action creates', () => {
    const OTHER = '00000000-0000-4000-8000-000000000003';
    const SKILL = '00000000-0000-4000-8000-000000000004';
    const types = [
      { id: SKILL, system_kind: 'skill', space_ids: [SPACE] },
      { id: TYPE, system_kind: null, space_ids: [] },
      { id: OTHER, system_kind: null, space_ids: [SPACE] },
    ];
    const lesson = { type_id: TYPE, space_ids: [SPACE] };
    const skill = { type_id: SKILL, space_ids: [SPACE] };
    expect(resultTypeFor({ result_type_id: OTHER }, lesson, types)).toBe(OTHER);
    expect(resultTypeFor({ result_type_id: null }, lesson, types)).toBe(TYPE);
    // A skill is a type of the system: one of its space instead.
    expect(resultTypeFor({ result_type_id: null }, skill, types)).toBe(OTHER);
    expect(resultTypeFor({ result_type_id: null }, skill, [types[0]!])).toBeNull();
    expect(actionEntryTitle('Fiche de révision', 'Les kana')).toBe('Fiche de révision : Les kana');
  });

  it('reads bold, italic and citations in a line, one in the other', () => {
    const plain = (text: string) => ({ text, bold: false, italic: false });
    expect(answerPieces('Tu as joué *Wonderwall* en **entier** [[ d1 ]].')).toEqual([
      plain('Tu as joué '),
      { text: 'Wonderwall', bold: false, italic: true },
      plain(' en '),
      { text: 'entier', bold: true, italic: false },
      plain(' '),
      { ref: 'd1' },
      plain('.'),
    ]);
    expect(answerPieces('**Vu [[e1]], *enfin*** ***oui***')).toEqual([
      { text: 'Vu ', bold: true, italic: false },
      { ref: 'e1' },
      { text: ', ', bold: true, italic: false },
      { text: 'enfin', bold: true, italic: true },
      plain(' '),
      { text: 'oui', bold: true, italic: true },
    ]);
    // Stars that mark nothing.
    for (const line of ['2*3*4 = 24', '3 * 4 * 5', 'une * seule', '5* et 4*', '**'])
      expect(answerPieces(line)).toEqual([plain(line)]);
    expect(answerPieces('')).toEqual([]);
  });

  it('leaves no trace of the citations left out of a document', () => {
    const entry = (ref: string) => (ref === 'e1' ? { id: TYPE, label: 'Katakana' } : null);
    expect(answerToDoc('- *Le 12* : lu [[d1]] [[e1]] [[p1]].', entry).content).toEqual([
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', text: 'Le 12', marks: [{ type: 'italic' }] },
                  { type: 'text', text: ' : lu ' },
                  { type: 'mention', attrs: { id: TYPE, label: 'Katakana' } },
                  { type: 'text', text: '.' },
                ],
              },
            ],
          },
        ],
      },
    ]);
  });

  it('writes an answer as a document: lists, bold, citations of entries as mentions', () => {
    const entry = (ref: string) => (ref === 'e1' ? { id: TYPE, label: 'Katakana' } : null);
    expect(answerToDoc('Vu [[e1]] et [[p2]].\n\n- un\n- **deux**\n## Titre', entry)).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Vu ' },
            { type: 'mention', attrs: { id: TYPE, label: 'Katakana' } },
            { type: 'text', text: ' et.' },
          ],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'un' }] }],
            },
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'deux', marks: [{ type: 'bold' }] }],
                },
              ],
            },
          ],
        },
        { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Titre' }] },
      ],
    });
  });
});
