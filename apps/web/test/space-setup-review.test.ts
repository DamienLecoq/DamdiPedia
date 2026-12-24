import {
  type Block,
  EMPTY_VIEW_CONFIG,
  type FieldDef,
  newWidget,
  type SetupProposal,
} from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { withExample } from '../src/space-setup/answer';
import {
  creationOf,
  fieldSummary,
  hasProblems,
  keptCount,
  lineCount,
  reviewOf,
  skillSummary,
  targetLeftOut,
  typeTargets,
  viewSummary,
  widgetLabel,
  actionLabel,
  automationLabel,
  type SetupReview,
} from '../src/space-setup/review';

const SONG = '0c8f6a8e-3b1e-4a55-9f3e-2f6c1d1e9a01';
const GONE = '0c8f6a8e-3b1e-4a55-9f3e-2f6c1d1e9a02';
/** The ids of the new types in the proposal, and those the creation gives them. */
const EXERCISE = '0c8f6a8e-3b1e-4a55-9f3e-2f6c1d1e9a03';
const CHORD = '0c8f6a8e-3b1e-4a55-9f3e-2f6c1d1e9a04';
const NEW_EXERCISE = '0c8f6a8e-3b1e-4a55-9f3e-2f6c1d1e9a05';
const NEW_CHORD = '0c8f6a8e-3b1e-4a55-9f3e-2f6c1d1e9a06';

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
    {
      id: EXERCISE,
      name: 'Exercice',
      icon: 'dumbbell',
      reason: 'La technique.',
      blocks: [],
      fields: [STATUS, TEMPO],
    },
    { id: CHORD, name: 'Accord', icon: null, reason: '', blocks: [], fields: [] },
  ],
  reuse: [
    { type_id: SONG, reason: 'Tes morceaux ont déjà leur type.' },
    { type_id: GONE, reason: 'Supprimé depuis.' },
  ],
  views: [],
  skills: [],
};

const SONG_TYPE = { id: SONG, name: 'Morceau', fields: [STATUS] };

function review(proposal: SetupProposal = PROPOSAL): SetupReview {
  return reviewOf(proposal, [SONG_TYPE]);
}

/** The ids the creation gives, in order. */
function newIds() {
  const ids = [NEW_EXERCISE, NEW_CHORD];
  return () => ids.shift() ?? crypto.randomUUID();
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
        fields: [STATUS],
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
    expect(creationOf(lines, newIds())).toEqual({
      types: [
        {
          id: NEW_EXERCISE,
          name: 'Exercice technique',
          icon: 'dumbbell',
          fields: [
            { ...STATUS, options: [{ value: 'maitrise', label: 'Maîtrisé' }] },
            { ...TEMPO, key: 'bpm', label: 'BPM' },
          ],
          template: null,
        },
      ],
      typeIds: [SONG],
      views: [],
      skills: [],
      dashboard: [],
      actions: [],
      automations: [],
    });

    exercise.fields = exercise.fields.map((field) => ({ ...field, kept: false }));
    const [reused] = lines.reuse;
    if (reused) reused.kept = false;
    expect(creationOf(lines, newIds())).toEqual({
      types: [
        {
          id: NEW_EXERCISE,
          name: 'Exercice technique',
          icon: 'dumbbell',
          fields: [],
          template: null,
        },
      ],
      typeIds: [],
      views: [],
      skills: [],
      dashboard: [],
      actions: [],
      automations: [],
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

describe('links and views of a proposed space', () => {
  const PICK: FieldDef = { key: 'accord', label: 'Accord', kind: 'entry_ref', ref_type_id: CHORD };
  const FAVORITE: FieldDef = {
    key: 'morceau',
    label: 'Morceau',
    kind: 'entry_ref',
    ref_type_id: SONG,
  };
  const WITH_VIEWS: SetupProposal = {
    ...PROPOSAL,
    types: [{ ...PROPOSAL.types[0]!, fields: [STATUS, TEMPO, PICK, FAVORITE] }, PROPOSAL.types[1]!],
    views: [
      {
        name: 'Par statut',
        layout: 'table',
        type_id: EXERCISE,
        config: {
          sort: { key: 'tempo', dir: 'desc' },
          filters: [
            { key: 'statut', op: 'is', value: ['a_travailler', 'acquis'] },
            { key: 'tempo', op: 'gte', value: 60 },
            { key: '$title', op: 'contains', value: 'gamme' },
          ],
          group_by: 'statut',
          hidden: ['$created', 'tempo'],
          cover: null,
        },
        reason: 'Où tu en es.',
      },
      {
        name: 'Morceaux',
        layout: 'gallery',
        type_id: SONG,
        config: { ...EMPTY_VIEW_CONFIG, group_by: 'statut', cover: '$picture' },
        reason: '',
      },
      { name: 'Disparue', layout: 'table', type_id: GONE, config: EMPTY_VIEW_CONFIG, reason: '' },
    ],
  };

  it('names the types the links and views show, and sums the views up', () => {
    const lines = review(WITH_VIEWS);
    expect(lines.views.map((line) => line.name)).toEqual(['Par statut', 'Morceaux']);
    expect([lineCount(lines), keptCount(lines)]).toEqual([5, 5]);
    const targets = typeTargets(lines, [SONG_TYPE]);
    expect(fieldSummary(PICK, targets)).toBe('Lien vers une fiche · Accord');
    expect(fieldSummary(FAVORITE, targets)).toBe('Lien vers une fiche · Morceau');
    const [byStatus, songs] = lines.views;
    expect(viewSummary(lines, byStatus!, targets)).toBe(
      'Tableau · Exercice · regroupée par statut · triée par tempo, décroissant · 3 filtres',
    );
    expect(viewSummary(lines, songs!, targets)).toBe(
      'Galerie · Morceau · regroupée par statut · couverture : image jointe à la fiche',
    );
  });

  it('creates the links and the views with the final ids, keys and choices', () => {
    const lines = review(WITH_VIEWS);
    const [exercise] = lines.types;
    exercise!.fields = [
      {
        kept: true,
        def: {
          ...STATUS,
          label: 'Niveau',
          options: [
            { value: 'a_travailler', label: 'À revoir' },
            { value: 'acquis', label: 'Acquis' },
          ],
        },
      },
      { kept: false, def: TEMPO },
      { kept: true, def: PICK },
      { kept: true, def: FAVORITE },
    ];
    const creation = creationOf(lines, newIds());
    expect(creation.types.map((type) => [type.id, type.fields.map((def) => def.key)])).toEqual([
      [NEW_EXERCISE, ['niveau', 'accord', 'morceau']],
      [NEW_CHORD, []],
    ]);
    expect(creation.types[0]?.fields.slice(1)).toEqual([
      { ...PICK, ref_type_id: NEW_CHORD },
      FAVORITE,
    ]);
    expect(creation.views).toEqual([
      {
        typeId: NEW_EXERCISE,
        name: 'Par statut',
        layout: 'table',
        config: {
          // The tempo is left out: its sort, filter and column go with it.
          sort: null,
          filters: [
            { key: 'niveau', op: 'is', value: ['a_revoir', 'acquis'] },
            { key: '$title', op: 'contains', value: 'gamme' },
          ],
          group_by: 'niveau',
          hidden: ['$created'],
          cover: null,
        },
      },
      {
        typeId: SONG,
        name: 'Morceaux',
        layout: 'gallery',
        config: { ...EMPTY_VIEW_CONFIG, group_by: 'statut', cover: '$picture' },
      },
    ]);
  });

  it('leaves out a link to a type left out, and the views of a type left out', () => {
    const lines = review(WITH_VIEWS);
    const [exercise, chord] = lines.types;
    chord!.kept = false;
    const targets = typeTargets(lines, [SONG_TYPE]);
    expect(targetLeftOut(PICK, targets)).toBe(
      'Le type « Accord » n’est pas gardé : ce champ ne sera pas créé.',
    );
    expect(targetLeftOut(FAVORITE, targets)).toBeUndefined();
    expect(creationOf(lines, newIds()).types[0]?.fields.map((def) => def.key)).toEqual([
      'statut',
      'tempo',
      'morceau',
    ]);

    exercise!.kept = false;
    lines.reuse[0]!.kept = false;
    expect(keptCount(lines)).toBe(0);
    expect(creationOf(lines, newIds()).views).toEqual([]);
  });

  it('asks for a name for each view kept', () => {
    const lines = review(WITH_VIEWS);
    lines.views[0]!.name = ' ';
    expect(hasProblems(lines)).toBe(true);
    lines.views[0]!.kept = false;
    expect(hasProblems(lines)).toBe(false);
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

describe('skills of a proposed space', () => {
  const KANA = '6a000000-0000-4000-8000-000000000001';
  const HIRAGANA = '6a000000-0000-4000-8000-000000000002';
  const KATAKANA = '6a000000-0000-4000-8000-000000000003';
  const WITH_SKILLS: SetupProposal = {
    types: [],
    reuse: [],
    views: [],
    skills: [
      { id: KANA, title: 'Kana', items: ['Allongements'], part_of: null, after: [], reason: '' },
      {
        id: HIRAGANA,
        title: 'Hiragana',
        items: ['présentation'],
        part_of: KANA,
        after: [],
        reason: 'Tu commences par là.',
      },
      {
        id: KATAKANA,
        title: 'Katakana',
        items: ['présentation', 'règles de katakanisation'],
        part_of: KANA,
        after: [HIRAGANA],
        reason: '',
      },
    ],
  };

  it('sums each skill up: its unit, what comes before, its things to know', () => {
    const lines = reviewOf(WITH_SKILLS, []);
    expect(lineCount(lines)).toBe(3);
    const katakana = lines.skills[2];
    if (!katakana) throw new Error('Missing line');
    expect(skillSummary(lines, katakana)).toBe(
      'Partie de « Kana » · Après « Hiragana » · 2 choses à savoir',
    );
    expect(skillSummary(lines, lines.skills[0]!)).toBe('1 chose à savoir');
  });

  it('creates the kept skills with their kept things to know, links to those left out dropped', () => {
    const lines = reviewOf(WITH_SKILLS, []);
    const [kana, hiragana, katakana] = lines.skills;
    if (!kana || !hiragana || !katakana) throw new Error('Missing line');
    hiragana.kept = false;
    katakana.title = ' Katakana de base ';
    katakana.items[1] = { ...katakana.items[1]!, kept: false };
    katakana.items.push({ key: 'empty', kept: true, label: '  ' });

    expect(keptCount(lines)).toBe(2);
    expect(skillSummary(lines, katakana)).toBe('Partie de « Kana » · 1 chose à savoir');
    expect(creationOf(lines).skills).toEqual([
      { id: KANA, title: 'Kana', items: ['Allongements'], partOf: null, after: [] },
      { id: KATAKANA, title: 'Katakana de base', items: ['présentation'], partOf: KANA, after: [] },
    ]);
  });

  it('asks for a name before creating a skill', () => {
    const lines = reviewOf(WITH_SKILLS, []);
    lines.skills[0]!.title = '   ';
    expect(hasProblems(lines)).toBe(true);
    lines.skills[0]!.kept = false;
    expect(hasProblems(lines)).toBe(false);
  });
});

describe('the template of a proposed type (spec 10.4)', () => {
  it('creates the kept blocks, renamed, as the template of the type', () => {
    const lines = reviewOf(
      {
        ...PROPOSAL,
        types: [
          {
            id: EXERCISE,
            name: 'Recette',
            icon: null,
            reason: '',
            fields: [],
            blocks: [
              {
                kind: 'steps',
                config: { title: 'Préparation', durations: true },
                data: { steps: [] },
              },
              {
                kind: 'sections',
                config: { title: 'Plan', line_label: null, text_label: 'Notes', repeats: false },
                data: { sections: [] },
              },
            ],
          },
        ],
        reuse: [],
        views: [],
      },
      [],
    );
    const [recipe] = lines.types;
    if (!recipe) throw new Error('no type');
    expect(recipe.blocks.every((item) => item.kept)).toBe(true);
    recipe.blocks = recipe.blocks.map((item, index) =>
      index === 0
        ? {
            ...item,
            block: {
              ...item.block,
              config: { ...item.block.config, title: ' Étapes ' },
            } as Block,
          }
        : { ...item, kept: false },
    );
    const [created] = creationOf(lines, () => NEW_EXERCISE).types;
    expect(created?.template).toEqual({
      type: 'doc',
      content: [
        {
          type: 'configBlock',
          attrs: {
            kind: 'steps',
            config: { title: 'Étapes', durations: true },
            data: { steps: [] },
          },
        },
        { type: 'paragraph' },
      ],
    });
  });
});

describe('widgets of a proposed space', () => {
  const WITH_WIDGETS: SetupProposal = {
    ...PROPOSAL,
    widgets: [
      { ...newWidget('number', 'w1', { measure: '$duration' }), reason: 'Ton temps.' },
      {
        ...newWidget('monthly', 'w2', { source: EXERCISE, measure: 'tempo' }),
        reason: 'Ton tempo.',
      },
      { ...newWidget('latest', 'w3', { source: CHORD }), reason: 'Tes accords.' },
      { ...newWidget('latest', 'w4', { source: GONE }), reason: 'Supprimé depuis.' },
    ],
  };

  it('names each widget as its dashboard will, and creates it on the final type and field', () => {
    const lines = review(WITH_WIDGETS);
    expect(lines.widgets.map((line) => widgetLabel(lines, line))).toEqual([
      'Temps de séance',
      'Total : Tempo par mois',
      'Dernières fiches « Accord »',
    ]);
    const [exercise, chord] = lines.types;
    exercise!.fields = exercise!.fields.map((field) =>
      field.def.key === 'tempo' ? { ...field, def: { ...field.def, label: 'BPM' } } : field,
    );
    chord!.kept = false;
    expect(keptCount(lines)).toBe(4);
    expect(
      creationOf(lines, newIds()).dashboard.map(({ id, source, measure }) => [id, source, measure]),
    ).toEqual([
      ['w1', '$sessions', '$duration'],
      ['w2', NEW_EXERCISE, 'bpm'],
    ]);

    exercise!.fields = exercise!.fields.map((field) => ({ ...field, kept: false }));
    lines.widgets[0]!.kept = false;
    expect(
      creationOf(lines, newIds()).dashboard.map(({ id, source, measure }) => [id, source, measure]),
    ).toEqual([['w2', NEW_EXERCISE, '$count']]);
  });

  it('names each action proposed, and creates it on the final type, or on the space', () => {
    const lines = reviewOf(
      {
        ...PROPOSAL,
        actions: [
          {
            name: 'Fiche mémo',
            instruction: 'Fais une fiche mémo avec 5 exemples.',
            target: 'entry',
            type_id: EXERCISE,
            period_days: null,
            knowledge: 'base_general',
            output: 'new_entry',
            reason: 'Pour réviser.',
          },
          {
            name: 'Bilan de la semaine',
            instruction: 'Fais le bilan de ma semaine.',
            target: 'space',
            type_id: null,
            period_days: 7,
            knowledge: 'base',
            output: 'answer',
            reason: '',
          },
          {
            name: 'Sur un type supprimé',
            instruction: 'Rien.',
            target: 'entry',
            type_id: GONE,
            period_days: null,
            knowledge: 'base',
            output: 'answer',
            reason: '',
          },
        ],
      },
      [SONG_TYPE],
    );
    expect(lines.actions.map((line) => actionLabel(lines, line))).toEqual([
      'Action « Fiche mémo », sur les fiches « Exercice »',
      'Action « Bilan de la semaine », sur l’espace (les 7 derniers jours)',
    ]);
    expect(creationOf(lines, newIds()).actions).toEqual([
      {
        name: 'Fiche mémo',
        instruction: 'Fais une fiche mémo avec 5 exemples.',
        target: 'entry',
        type_id: NEW_EXERCISE,
        period_days: null,
        knowledge: 'base_general',
        output: 'new_entry',
      },
      expect.objectContaining({ name: 'Bilan de la semaine', target: 'space', period_days: 7 }),
    ]);
    // Its type left out, the action on it goes too.
    const exercise = lines.types.find((line) => line.id === EXERCISE);
    if (exercise) exercise.kept = false;
    expect(creationOf(lines, newIds()).actions.map((action) => action.name)).toEqual([
      'Bilan de la semaine',
    ]);
  });
  it('names each automation proposed, and creates it on the final type, fields and choices', () => {
    const lines = reviewOf(
      {
        ...PROPOSAL,
        automations: [
          {
            type_id: EXERCISE,
            trigger: 'worked_on',
            when_field: null,
            when_value: null,
            field: 'statut',
            value: 'acquis',
            only_from: [null, 'a_travailler'],
            reason: 'Il avance seul.',
          },
          {
            type_id: SONG,
            trigger: 'worked_on',
            when_field: null,
            when_value: null,
            field: 'statut',
            value: 'acquis',
            only_from: null,
            reason: '',
          },
          {
            type_id: GONE,
            trigger: 'worked_on',
            when_field: null,
            when_value: null,
            field: 'statut',
            value: 'acquis',
            only_from: null,
            reason: '',
          },
        ],
      },
      [SONG_TYPE],
    );
    expect(lines.automations.map((line) => automationLabel(lines, line))).toEqual([
      'Règle « Exercice · quand j’y travaille » : « Statut » passe à « Acquis », s’il vaut « Vide » ou « À travailler »',
      'Règle « Morceau · quand j’y travaille » : « Statut » passe à « Acquis »',
    ]);

    // The field renamed, its choices too: the rule follows.
    const exercise = lines.types.find((line) => line.id === EXERCISE);
    if (!exercise) throw new Error('Missing line');
    exercise.fields = exercise.fields.map((field) =>
      field.def.key === 'statut'
        ? {
            ...field,
            def: {
              ...STATUS,
              label: 'État',
              options: [
                { value: 'a_travailler', label: 'À faire' },
                { value: 'acquis', label: 'Su' },
              ],
            },
          }
        : field,
    );
    expect(creationOf(lines, newIds()).automations).toEqual([
      {
        type_id: NEW_EXERCISE,
        trigger: 'worked_on',
        when_field: null,
        when_value: null,
        field: 'etat',
        value: 'su',
        only_from: [null, 'a_faire'],
      },
      expect.objectContaining({ type_id: SONG, field: 'statut', value: 'acquis' }),
    ]);

    // Its field left out, or its type: the rule goes.
    exercise.fields = exercise.fields.map((field) => ({
      ...field,
      kept: field.def.key !== 'statut',
    }));
    expect(creationOf(lines, newIds()).automations.map((rule) => rule.type_id)).toEqual([SONG]);
    const [song] = lines.reuse;
    if (song) song.kept = false;
    expect(creationOf(lines, newIds()).automations).toEqual([]);
  });
});
