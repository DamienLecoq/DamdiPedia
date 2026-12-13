import type { FieldDef, SetupProposal } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { withExample } from '../src/space-setup/answer';
import {
  creationOf,
  fieldSummary,
  hasProblems,
  keptCount,
  lineCount,
  reviewOf,
  type SetupReview,
} from '../src/space-setup/review';

const SONG = '0c8f6a8e-3b1e-4a55-9f3e-2f6c1d1e9a01';
const GONE = '0c8f6a8e-3b1e-4a55-9f3e-2f6c1d1e9a02';

const STATUS: FieldDef = {
  key: 'statut',
  label: 'Statut',
  kind: 'status',
  options: [
    { value: 'a_travailler', label: 'À travailler' },
    { value: 'acquis', label: 'Acquis' },
  ],
};
const TEMPO: FieldDef = { key: 'tempo', label: 'Tempo', kind: 'number', unit: 'bpm', min: 40 };

const PROPOSAL: SetupProposal = {
  types: [
    { name: 'Exercice', icon: 'dumbbell', reason: 'La technique.', fields: [STATUS, TEMPO] },
    { name: 'Accord', icon: null, reason: '', fields: [] },
  ],
  reuse: [
    { type_id: SONG, reason: 'Tes morceaux ont déjà leur type.' },
    { type_id: GONE, reason: 'Supprimé depuis.' },
  ],
};

function review(): SetupReview {
  return reviewOf(PROPOSAL, [{ id: SONG, name: 'Morceau' }]);
}

describe('review of a proposed space', () => {
  it('keeps everything at first, and names the old types still there', () => {
    const lines = review();
    expect(lines.types.map((line) => [line.key, line.kept, line.name])).toEqual([
      ['type-0', true, 'Exercice'],
      ['type-1', true, 'Accord'],
    ]);
    expect(lines.types[0]?.fields.every((field) => field.kept)).toBe(true);
    expect(lines.reuse).toEqual([
      {
        key: `reuse-${SONG}`,
        kept: true,
        typeId: SONG,
        name: 'Morceau',
        reason: 'Tes morceaux ont déjà leur type.',
      },
    ]);
    expect([lineCount(lines), keptCount(lines)]).toEqual([3, 3]);
  });

  it('creates what stays checked, its keys made from the final names', () => {
    const lines = review();
    const [exercise, chord] = lines.types;
    if (!exercise || !chord) throw new Error('Missing lines');
    exercise.name = '  Exercice technique ';
    exercise.fields = [
      {
        kept: true,
        def: { ...STATUS, options: [{ value: 'a_travailler', label: ' Maîtrisé ' }] },
      },
      { kept: true, def: { ...TEMPO, label: 'BPM' } },
    ];
    chord.kept = false;

    expect(keptCount(lines)).toBe(2);
    expect(creationOf(lines)).toEqual({
      types: [
        {
          name: 'Exercice technique',
          icon: 'dumbbell',
          fields: [
            { ...STATUS, options: [{ value: 'maitrise', label: 'Maîtrisé' }] },
            { ...TEMPO, key: 'bpm', label: 'BPM' },
          ],
        },
      ],
      typeIds: [SONG],
    });

    exercise.fields = exercise.fields.map((field) => ({ ...field, kept: false }));
    const [reused] = lines.reuse;
    if (reused) reused.kept = false;
    expect(creationOf(lines)).toEqual({
      types: [{ name: 'Exercice technique', icon: 'dumbbell', fields: [] }],
      typeIds: [],
    });
  });

  it('gives distinct keys to fields renamed alike', () => {
    const lines = review();
    const [exercise] = lines.types;
    if (!exercise) throw new Error('Missing line');
    exercise.fields = [
      { kept: true, def: { ...TEMPO, label: 'Tempo' } },
      { kept: true, def: { ...TEMPO, key: 'tempo_cible', label: 'Tempo' } },
    ];
    expect(creationOf(lines).types[0]?.fields.map((def) => def.key)).toEqual(['tempo', 'tempo_2']);
  });

  it('finds the problems of the kept types only', () => {
    const lines = review();
    const [exercise] = lines.types;
    if (!exercise) throw new Error('Missing line');
    expect(hasProblems(lines)).toBe(false);

    exercise.name = ' ';
    expect(hasProblems(lines)).toBe(true);
    exercise.kept = false;
    expect(hasProblems(lines)).toBe(false);

    exercise.kept = true;
    exercise.name = 'Exercice';
    exercise.fields = [
      {
        kept: true,
        def: { ...STATUS, options: [...(STATUS.options ?? []), { value: 'x', label: 'acquis' }] },
      },
    ];
    expect(hasProblems(lines)).toBe(true);
    exercise.fields = [{ kept: false, def: { ...STATUS, label: '' } }];
    expect(hasProblems(lines)).toBe(false);
  });

  it('sums up what a field holds', () => {
    expect(fieldSummary({ ...TEMPO, max: 240 })).toBe('Nombre · bpm · de 40 à 240');
    expect(fieldSummary(TEMPO)).toBe('Nombre · bpm · 40 au moins');
    expect(fieldSummary({ key: 'capo', label: 'Capo', kind: 'number', max: 7.5 })).toBe(
      'Nombre · 7,5 au plus',
    );
    expect(fieldSummary({ key: 'note', label: 'Note', kind: 'rating20' })).toBe('Note sur 20');
  });
});

describe('example added to an answer', () => {
  it('starts the answer, or follows it after a comma', () => {
    expect(withExample('', 'Des morceaux')).toBe('Des morceaux');
    expect(withExample('  ', 'Des morceaux')).toBe('Des morceaux');
    expect(withExample('Des morceaux ', 'Des exercices')).toBe('Des morceaux, des exercices');
    expect(withExample('Je joue.', 'Des exercices')).toBe('Je joue. Des exercices');
  });

  it('keeps acronyms, and never adds an example twice', () => {
    expect(withExample('Switch 2', 'PC')).toBe('Switch 2, PC');
    expect(withExample('Des morceaux, des exercices', 'Des Exercices')).toBe(
      'Des morceaux, des exercices',
    );
  });
});
