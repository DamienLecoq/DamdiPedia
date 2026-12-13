import type { EntryType, FieldDef } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import {
  cleanDraft,
  draftOf,
  draftProblems,
  isValidDraft,
  moveField,
  newField,
  sameDraft,
  withOption,
  type TypeDraft,
} from '../src/type-editor/draft';

const select: FieldDef = {
  key: 'niveau',
  label: 'Niveau',
  kind: 'select',
  options: [{ value: 'facile', label: 'Facile' }],
};

function draft(fields: FieldDef[] = [], name = 'Morceau'): TypeDraft {
  return { name, icon: 'music', fields };
}

describe('type drafts', () => {
  it('opens a type with the default icon when it has none', () => {
    const type = { name: 'Note', icon: null, fields: [] } as unknown as EntryType;
    expect(draftOf(type)).toEqual({ name: 'Note', icon: 'shapes', fields: [] });
  });

  it('cleans what is saved: trimmed texts, no empty unit, no false flags', () => {
    const cleaned = cleanDraft(
      draft(
        [
          { key: 'tempo', label: ' Tempo ', kind: 'number', unit: '  ', required: false },
          { ...select, options: [{ value: 'facile', label: ' Facile ' }], required: true },
        ],
        ' Morceau ',
      ),
    );
    expect(cleaned).toEqual({
      name: 'Morceau',
      icon: 'music',
      fields: [
        { key: 'tempo', label: 'Tempo', kind: 'number' },
        { ...select, required: true },
      ],
    });
  });

  it('sees no change when only spaces or property order differ', () => {
    const saved = draft([{ key: 'tempo', label: 'Tempo', kind: 'number', min: 20 }]);
    const edited = draft([{ min: 20, kind: 'number', label: 'Tempo ', key: 'tempo' }]);
    expect(sameDraft(saved, edited)).toBe(true);
    expect(sameDraft(saved, draft([{ key: 'tempo', label: 'Tempo', kind: 'number' }]))).toBe(false);
  });

  it('finds what keeps a draft from being saved', () => {
    const problems = draftProblems(
      draft(
        [
          { key: 'tempo', label: ' ', kind: 'number', min: 300, max: 20 },
          {
            ...select,
            options: [
              { value: 'facile', label: 'Facile' },
              { value: 'facile_2', label: 'facile ' },
              { value: 'vide', label: '' },
            ],
          },
        ],
        '  ',
      ),
    );
    expect(problems.name).toBe('Le type a besoin d’un nom.');
    expect(problems.fields.get('tempo')).toEqual([
      'Chaque champ a besoin d’un nom.',
      'Le minimum dépasse le maximum.',
    ]);
    expect(problems.fields.get('niveau')).toEqual([
      'Chaque choix a besoin d’un nom.',
      'Deux choix portent le même nom.',
    ]);
  });

  it('accepts a correct draft', () => {
    expect(isValidDraft(draft([select, { key: 'tempo', label: 'Tempo', kind: 'number' }]))).toBe(
      true,
    );
    expect(isValidDraft(draft([], ''))).toBe(false);
  });

  it('gives a new field a key of its own, kept when it is renamed', () => {
    const fields = [select];
    expect(newField(' Niveau ', 'text', fields)).toEqual({
      key: 'niveau_2',
      label: 'Niveau',
      kind: 'text',
    });
    expect(newField('Plateforme', 'multi_select', fields)).toEqual({
      key: 'plateforme',
      label: 'Plateforme',
      kind: 'multi_select',
      options: [],
    });
    expect(newField('12 cordes', 'checkbox', fields).key).toBe('champ_12_cordes');
  });

  it('adds options with values of their own', () => {
    const withTwo = withOption(withOption(select, 'Difficile'), ' facile ');
    expect(withTwo.options).toEqual([
      { value: 'facile', label: 'Facile' },
      { value: 'difficile', label: 'Difficile' },
      { value: 'facile_2', label: 'facile' },
    ]);
    expect(withOption({ ...select, options: undefined }, '3 étoiles').options).toEqual([
      { value: 'choix_3_etoiles', label: '3 étoiles' },
    ]);
  });

  it('moves a field up or down, and nowhere past the ends', () => {
    const a: FieldDef = { key: 'a', label: 'A', kind: 'text' };
    const b: FieldDef = { key: 'b', label: 'B', kind: 'text' };
    const c: FieldDef = { key: 'c', label: 'C', kind: 'text' };
    expect(moveField([a, b, c], 'c', -1)).toEqual([a, c, b]);
    expect(moveField([a, b, c], 'a', 1)).toEqual([b, a, c]);
    expect(moveField([a, b, c], 'a', -1)).toEqual([a, b, c]);
    expect(moveField([a, b, c], 'c', 1)).toEqual([a, b, c]);
    expect(moveField([a, b, c], 'z', 1)).toEqual([a, b, c]);
  });
});
