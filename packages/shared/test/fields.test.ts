import { describe, expect, it } from 'vitest';
import {
  canFillFromWeb,
  readFieldSources,
  withFieldValue,
  fieldDefSchema,
  fieldDefsSchema,
  fieldValueProblem,
  formatDuration,
  keyFromLabel,
  parseDuration,
  parseFieldDefs,
  readFieldValue,
  referencedIds,
  type FieldDef,
} from '../src/fields';

const status: FieldDef = {
  key: 'statut',
  label: 'Statut',
  kind: 'status',
  options: [
    { value: 'backlog', label: 'Backlog' },
    { value: 'en_cours', label: 'En cours' },
  ],
};

describe('keyFromLabel', () => {
  it('builds a stable ASCII key from a French label', () => {
    expect(keyFromLabel('Date de fin', [])).toBe('date_de_fin');
    expect(keyFromLabel('Durée moyenne (h)', [])).toBe('duree_moyenne_h');
    expect(keyFromLabel('  Capo  ', [])).toBe('capo');
  });

  it('never starts with a digit and never returns an empty key', () => {
    expect(keyFromLabel('100 %', [])).toBe('champ_100');
    expect(keyFromLabel('名前', [])).toBe('champ');
    expect(keyFromLabel('', [], 'choix')).toBe('choix');
  });

  it('stays unique among the keys already taken', () => {
    expect(keyFromLabel('Note', ['note'])).toBe('note_2');
    expect(keyFromLabel('Note', ['note', 'note_2'])).toBe('note_3');
  });

  it('produces keys the schema accepts, even for long labels', () => {
    const key = keyFromLabel('Un libellé vraiment très long pour un champ de fiche', ['x']);
    expect(fieldDefSchema.safeParse({ key, label: 'x', kind: 'text' }).success).toBe(true);
  });
});

describe('fieldDefSchema', () => {
  it('accepts the system field definitions', () => {
    const defs = [
      { key: 'date', label: 'Date', kind: 'date', required: true },
      { key: 'duration_min', label: 'Durée', kind: 'number', unit: 'min', min: 0 },
      status,
    ];
    expect(fieldDefsSchema.safeParse(defs).success).toBe(true);
  });

  it('rejects duplicate keys, duplicate option values and inverted bounds', () => {
    expect(fieldDefsSchema.safeParse([status, status]).success).toBe(false);
    const duplicated = { ...status, options: [status.options![0], status.options![0]] };
    expect(fieldDefSchema.safeParse(duplicated).success).toBe(false);
    expect(
      fieldDefSchema.safeParse({ key: 'bpm', label: 'BPM', kind: 'number', min: 10, max: 5 })
        .success,
    ).toBe(false);
  });

  it('rejects keys that are not plain identifiers', () => {
    expect(fieldDefSchema.safeParse({ key: '_sources', label: 'x', kind: 'text' }).success).toBe(
      false,
    );
    expect(fieldDefSchema.safeParse({ key: 'Statut', label: 'x', kind: 'text' }).success).toBe(
      false,
    );
  });
});

describe('parseFieldDefs', () => {
  it('keeps the valid definitions of a damaged list', () => {
    const stored = [
      status,
      { key: 'Bad key', label: 'x', kind: 'text' },
      { key: 'statut', label: 'Doublon', kind: 'text' },
      { key: 'bpm', label: 'BPM', kind: 'number' },
    ];
    expect(parseFieldDefs(stored).map((def) => def.key)).toEqual(['statut', 'bpm']);
  });

  it('reads anything else as no field', () => {
    expect(parseFieldDefs(null)).toEqual([]);
    expect(parseFieldDefs({ key: 'bpm' })).toEqual([]);
  });
});

describe('readFieldValue', () => {
  it('keeps values that fit the field', () => {
    expect(readFieldValue(status, 'en_cours')).toBe('en_cours');
    expect(readFieldValue({ key: 'bpm', label: 'BPM', kind: 'number' }, 87)).toBe(87);
    expect(readFieldValue({ key: 'fini', label: 'Fini', kind: 'checkbox' }, false)).toBe(false);
    expect(readFieldValue({ key: 'fin', label: 'Fin', kind: 'date' }, '2026-12-14')).toBe(
      '2026-12-14',
    );
  });

  it('reads values that no longer fit as empty', () => {
    expect(readFieldValue(status, 'abandonne')).toBeUndefined();
    expect(readFieldValue({ key: 'bpm', label: 'BPM', kind: 'number' }, '87')).toBeUndefined();
    expect(readFieldValue({ key: 'avis', label: 'Avis', kind: 'text' }, '   ')).toBeUndefined();
    expect(readFieldValue({ key: 'fin', label: 'Fin', kind: 'date' }, 'hier')).toBeUndefined();
  });

  it('keeps only known options of a multi-select', () => {
    const platforms: FieldDef = {
      key: 'plateforme',
      label: 'Plateforme',
      kind: 'multi_select',
      options: [
        { value: 'switch_2', label: 'Switch 2' },
        { value: 'pc', label: 'PC' },
      ],
    };
    expect(readFieldValue(platforms, ['pc', 'ps5'])).toEqual(['pc']);
    expect(readFieldValue(platforms, ['ps5'])).toBeUndefined();
  });
});

describe('fieldValueProblem', () => {
  const capo: FieldDef = { key: 'capo', label: 'Capo', kind: 'number', min: 0, max: 12 };

  it('checks bounds, required values and links', () => {
    expect(fieldValueProblem(capo, 2)).toBeNull();
    expect(fieldValueProblem(capo, 13)).toBe('above_max');
    expect(fieldValueProblem(capo, -1)).toBe('below_min');
    expect(fieldValueProblem({ ...capo, required: true }, undefined)).toBe('required');
    expect(fieldValueProblem(capo, undefined)).toBeNull();
    const link: FieldDef = { key: 'tuto', label: 'Tutoriel', kind: 'youtube' };
    expect(fieldValueProblem(link, 'https://www.youtube.com/watch?v=abc')).toBeNull();
    expect(fieldValueProblem(link, 'youtube.com/watch')).toBe('not_a_url');
    expect(fieldValueProblem(link, 'javascript:alert(1)')).toBe('not_a_url');
  });
});

describe('durations', () => {
  it('reads the usual ways of writing a duration', () => {
    expect(parseDuration('90')).toBe(90);
    expect(parseDuration('45 min')).toBe(45);
    expect(parseDuration('1h30')).toBe(90);
    expect(parseDuration('1 h 05')).toBe(65);
    expect(parseDuration('2h')).toBe(120);
    expect(parseDuration('1:30')).toBe(90);
  });

  it('refuses what it cannot read', () => {
    expect(parseDuration('')).toBeNull();
    expect(parseDuration('beaucoup')).toBeNull();
    expect(parseDuration('1h75')).toBeNull();
  });

  it('formats minutes for display', () => {
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(60)).toBe('1 h');
    expect(formatDuration(65)).toBe('1 h 05');
  });
});

describe('links to an entry', () => {
  const chapter: FieldDef = {
    key: 'chapitre',
    label: 'Chapitre',
    kind: 'entry_ref',
    ref_type_id: '0b6f2a5e-4c1d-4e8a-9f3b-2d7c6e1a9b40',
  };
  const id = '5c0e9d1a-8b7f-4a2e-9c3d-1e6f2a7b8c90';

  it('keeps the type of the entries it links to', () => {
    expect(fieldDefSchema.parse(chapter)).toEqual(chapter);
    expect(fieldDefSchema.safeParse({ ...chapter, ref_type_id: 'chapitre' }).success).toBe(false);
  });

  it('reads an entry id, and nothing else', () => {
    expect(readFieldValue(chapter, id)).toBe(id);
    expect(readFieldValue(chapter, 'Les kana')).toBeUndefined();
    expect(readFieldValue(chapter, 12)).toBeUndefined();
  });

  it('lists the entries the fields point to, once each', () => {
    const other: FieldDef = { key: 'voir', label: 'Voir', kind: 'entry_ref' };
    const note: FieldDef = { key: 'note', label: 'Note', kind: 'text' };
    expect(
      referencedIds([chapter, other, note], { chapitre: id, voir: id.toUpperCase(), note: id }),
    ).toEqual([id]);
    expect(referencedIds([chapter], { chapitre: 'pas un identifiant' })).toEqual([]);
  });
});

describe('sources of the values found on the web', () => {
  const page = { url: 'https://howlongtobeat.com/game/42818', date: '2026-12-24' };

  it('reads them with indulgence and lets a value changed by hand forget its own', () => {
    const fields = { prix: 20, duree: 480, _sources: { duree: page, prix: { url: 'Fnac' } } };
    expect(readFieldSources(fields)).toEqual({ duree: page });
    expect(readFieldSources({ _sources: 'x' })).toEqual({});
    expect(withFieldValue(fields, 'prix', 15)).toEqual({
      prix: 15,
      duree: 480,
      _sources: { duree: page },
    });
    expect(withFieldValue(fields, 'duree', undefined)).toEqual({
      prix: 20,
      _sources: { prix: { url: 'Fnac' } },
    });
    expect(withFieldValue({ duree: 480, _sources: { duree: page } }, 'duree', 500)).toEqual({
      duree: 500,
    });
  });

  it('holds for one public value only', () => {
    const def = { key: 'avis', label: 'Avis', kind: 'long_text' as const, web_fillable: true };
    expect(canFillFromWeb(def)).toBe(false);
    expect(canFillFromWeb({ ...def, kind: 'number' })).toBe(true);
    expect(canFillFromWeb({ ...def, kind: 'number', web_fillable: undefined })).toBe(false);
  });
});
