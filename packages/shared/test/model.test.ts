import { describe, expect, it } from 'vitest';
import { entryTypeSchema } from '../src/model';

const row = {
  id: '6f1c2a54-0d7e-4f4b-9a39-2b8f3f2b1c11',
  name: 'Morceau',
  icon: 'music',
  color: null,
  system_kind: null,
  fields: [
    { key: 'capo', label: 'Capo', kind: 'number', min: 0, max: 12 },
    { key: 'Accords', label: 'x', kind: 'chords' },
  ],
  display: { cover_field: 'pochette' },
  created_at: '2026-12-13T10:00:00Z',
  updated_at: '2026-12-13T10:00:00Z',
};

describe('entryTypeSchema', () => {
  it('reads a stored type and leaves out a damaged field definition', () => {
    const type = entryTypeSchema.parse(row);
    expect(type.fields.map((def) => def.key)).toEqual(['capo']);
    expect(type.display.cover_field).toBe('pochette');
  });

  it('reads an unexpected display setting as empty', () => {
    expect(entryTypeSchema.parse({ ...row, display: 'grille' }).display).toEqual({});
  });
});
