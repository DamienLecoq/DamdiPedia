import {
  blockNode,
  FILTER_OPS,
  TYPE_EDITOR_FIELD_KINDS,
  TYPE_ICON_NAMES,
  SETUP_VIEW_LAYOUTS,
  type AiProvider,
  type GenerateStructuredInput,
  type GenerateStructuredResult,
  type SetupProposalAnswer,
} from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { AiQuotaError } from '../src/ai/errors';
import {
  checkBlocks,
  checkFormats,
  checkProposal,
  checkQuestions,
  checkSkills,
} from '../src/setup/check';
import {
  buildContentsPrompt,
  buildProposalPrompt,
  buildQuestionsPrompt,
} from '../src/setup/prompt';
import {
  askSetupQuestions,
  proposeSetup,
  proposeTypeContents,
  SetupError,
  TypeNotFoundError,
} from '../src/setup/run';
import {
  fakeStore,
  IDS,
  setupProposalAnswer,
  setupQuestionsAnswer,
  SPACES,
  TYPES,
  writtenField,
  writtenView,
  sequentialIds,
} from './fixtures';

const BASICS = { name: 'Guitare', description: 'Folk, avec des tutos YouTube' };

const ANSWERS = [
  { question: 'Que veux-tu suivre dans cet espace ?', answer: 'Des exercices de technique' },
  { question: 'Comment notes-tu où tu en es ?', answer: null },
];

type JsonNode = Record<string, unknown>;

function at(schema: JsonNode, path: string[]): JsonNode | undefined {
  let current: unknown = schema;
  for (const key of path) current = (current as JsonNode | undefined)?.[key];
  return current as JsonNode | undefined;
}

const TYPE_PROPERTIES = ['properties', 'types', 'items', 'properties'];
const REUSE_TYPE = ['properties', 'reuse', 'items', 'properties', 'type'];

/** Ids of the new types, in order: 00000000-0000-4000-8000-000000000001… */
function newIds() {
  let count = 0;
  return () => `00000000-0000-4000-8000-${String(++count).padStart(12, '0')}`;
}
const NEW_1 = '00000000-0000-4000-8000-000000000001';
const NEW_2 = '00000000-0000-4000-8000-000000000002';

function checked(answer: SetupProposalAnswer) {
  const { refs } = buildProposalPrompt(
    { ...BASICS, answers: [] },
    { spaces: SPACES, types: TYPES },
  );
  return checkProposal({ answer, types: TYPES, refs, newId: newIds() });
}

function fakeAi(result: Promise<GenerateStructuredResult>) {
  return {
    generateText: vi.fn(),
    generateStructured: vi.fn((_input: GenerateStructuredInput) => result),
  } satisfies AiProvider;
}

describe('buildQuestionsPrompt', () => {
  it('gives the name of the space and its sentence of context', () => {
    const { system, prompt, schema } = buildQuestionsPrompt(BASICS);
    expect(prompt).toContain('« Guitare »');
    expect(prompt).toContain('« Folk, avec des tutos YouTube »');
    expect(system).toContain('de 3 à 6 questions');
    expect(at(schema, ['properties', 'questions'])).toBeDefined();
    expect(buildQuestionsPrompt({ name: 'Guitare', description: null }).prompt).toContain(
      'Phrase de contexte : (aucune)',
    );
  });

  it('gives the goals the space takes in, and says nothing of them without any', () => {
    const goals = ['Jouer Wonderwall en entier', 'Accompagner une chanson'];
    const said = '(ses objectifs, déjà notés dans l’app)'.replaceAll('’', "'");
    for (const { prompt } of [
      buildQuestionsPrompt({ ...BASICS, goals }),
      buildProposalPrompt({ ...BASICS, goals, answers: [] }, { spaces: SPACES, types: TYPES }),
    ]) {
      expect(prompt).toContain(said);
      expect(prompt).toContain('« Jouer Wonderwall en entier »');
      expect(prompt).toContain('« Accompagner une chanson »');
    }
    expect(buildQuestionsPrompt(BASICS).prompt).not.toContain('objectif');
    expect(buildQuestionsPrompt({ ...BASICS, goals: [] }).prompt).not.toContain('objectif');
  });
});

describe('buildProposalPrompt', () => {
  it('gives the answers, the user’s types by reference, and the allowed icons', () => {
    const { prompt, refs } = buildProposalPrompt(
      { ...BASICS, answers: ANSWERS },
      { spaces: SPACES, types: TYPES },
    );
    expect(prompt).toContain(
      '1. Que veux-tu suivre dans cet espace ? → Des exercices de technique',
    );
    expect(prompt).toContain('2. Comment notes-tu où tu en es ? → je ne sais pas');
    expect(prompt).toContain(
      '- t1 : Morceau (espaces : Guitare) ; champs : Statut (statut), Capo (nombre), BPM (nombre), Grattage (texte), Accords (texte)',
    );
    expect(prompt).toContain('- t2 : Leçon (espaces : Japonais) ; champs : Vue (case à cocher)');
    expect(prompt).toContain('Icônes permises : shapes, notebook-pen');
    expect(prompt).not.toContain(IDS.morceau);
    expect([...refs]).toEqual([
      ['t1', IDS.morceau],
      ['t2', IDS.lecon],
    ]);
  });

  it('limits icons, kinds and references to those the app knows', () => {
    const { schema } = buildProposalPrompt(
      { ...BASICS, answers: [] },
      { spaces: SPACES, types: TYPES },
    );
    expect(at(schema, [...TYPE_PROPERTIES, 'icon'])?.enum).toEqual([...TYPE_ICON_NAMES]);
    expect(at(schema, [...TYPE_PROPERTIES, 'fields', 'items', 'properties', 'kind'])?.enum).toEqual(
      [...TYPE_EDITOR_FIELD_KINDS],
    );
    expect(at(schema, REUSE_TYPE)?.enum).toEqual(['t1', 't2']);
    const view = ['properties', 'views', 'items', 'properties'];
    expect(at(schema, [...view, 'layout'])?.enum).toEqual([...SETUP_VIEW_LAYOUTS]);
    expect(at(schema, [...view, 'filters', 'items', 'properties', 'op'])?.enum).toEqual([
      ...FILTER_OPS,
    ]);
    const block = [...TYPE_PROPERTIES, 'blocks', 'items', 'properties'];
    expect(at(schema, [...block, 'kind'])?.enum).toEqual([
      'table',
      'sections',
      'steps',
      'grid',
      'notation',
    ]);
    expect(at(schema, [...block, 'columns', 'items', 'properties', 'kind'])?.enum).toEqual([
      'text',
      'number',
      'checkbox',
    ]);
  });

  it('says when there is no answer and no type', () => {
    const { prompt, schema, refs } = buildProposalPrompt(
      { name: 'Salle de sport', description: null, answers: [] },
      { spaces: [], types: [] },
    );
    expect(prompt).toContain('(aucune : elle a préféré passer les questions)');
    expect(prompt).toContain('Ses types existants :\n(aucun)');
    expect(refs.size).toBe(0);
    expect(at(schema, REUSE_TYPE)?.enum).toBeUndefined();
  });
});

describe('checkQuestions', () => {
  it('keeps at most 6 questions and 4 short examples each, without repeats', () => {
    const { questions } = checkQuestions({
      questions: [
        {
          question: '  Que veux-tu   suivre ? ',
          examples: [
            'Des morceaux',
            'des morceaux',
            ' ',
            'Des exercices',
            'La théorie',
            'Les tabs',
            'Autre',
          ],
        },
        { question: 'Que veux-tu suivre ?', examples: [] },
        { question: '   ', examples: ['Rien'] },
        ...['A ?', 'B ?', 'C ?', 'D ?', 'E ?', 'F ?'].map((question) => ({
          question,
          examples: [],
        })),
      ],
    });
    expect(questions.map((question) => question.text)).toEqual([
      'Que veux-tu suivre ?',
      'A ?',
      'B ?',
      'C ?',
      'D ?',
      'E ?',
    ]);
    expect(questions[0]?.examples).toEqual([
      'Des morceaux',
      'Des exercices',
      'La théorie',
      'Les tabs',
    ]);
  });

  it('refuses an answer without a question', () => {
    expect(() => checkQuestions({ questions: [{ question: ' ', examples: [] }] })).toThrow();
  });
});

describe('the formats of training proposed (spec 6.6)', () => {
  it('keeps the known formats, each once, in their order', () => {
    expect(
      checkFormats([
        { format: 'Practical', reason: 'Tu joues.' },
        { format: 'danse', reason: '' },
        { format: 'mcq', reason: 'La théorie.' },
        { format: 'practical', reason: 'Encore.' },
      ]),
    ).toEqual([
      { format: 'practical', reason: 'Tu joues.' },
      { format: 'mcq', reason: 'La théorie.' },
    ]);
    expect(checkFormats(undefined)).toEqual([]);
  });

  it('asks for them in the proposal', () => {
    const prompt = buildProposalPrompt(
      { name: 'Guitare', description: null, answers: [] },
      { spaces: [], types: [] },
    );
    expect(prompt.system).toContain("Les formats d'entraînement (training_formats)");
  });
});

describe('checkProposal', () => {
  it('keeps the actions proposed: on the space with a period, on a type of it, or on its entries', () => {
    const action = (on: string, extra: Record<string, unknown> = {}) => ({
      name: `Action ${on}`,
      instruction: 'Fais quelque chose.',
      on,
      output: 'answer',
      knowledge: 'base',
      period_days: null,
      reason: 'Utile.',
      ...extra,
    });
    const proposal = checked(
      setupProposalAnswer({
        actions: [
          action('Exercice', { output: 'new_entry', knowledge: 'base_general', period_days: 30 }),
          action('espace', { period_days: 7 }),
          action('fiches'),
          action('t1'),
          // On a type that is not part of the space, named twice, or empty: left out.
          action('Recette'),
          action('espace', { name: 'Action Exercice' }),
          action('espace', { instruction: '  ' }),
          action('espace', { name: 'Bilan annuel', period_days: 12 }),
        ],
      }),
    );
    expect(proposal.actions).toEqual([
      {
        name: 'Action Exercice',
        instruction: 'Fais quelque chose.',
        target: 'entry',
        type_id: NEW_1,
        period_days: null,
        knowledge: 'base_general',
        output: 'new_entry',
        reason: 'Utile.',
      },
      expect.objectContaining({
        name: 'Action espace',
        target: 'space',
        type_id: null,
        period_days: 7,
      }),
      expect.objectContaining({ name: 'Action fiches', target: 'entry', type_id: null }),
      expect.objectContaining({ name: 'Action t1', target: 'entry', type_id: IDS.morceau }),
    ]);
    expect(
      checked(
        setupProposalAnswer({
          actions: [action('espace', { name: 'Bilan annuel', period_days: 12 })],
        }),
      ).actions,
    ).toEqual([expect.objectContaining({ period_days: null })]);
  });

  it('keeps the automations proposed on a type of the space, with fields and values it has', () => {
    const rule = (extra: Record<string, unknown> = {}) => ({
      on: 'Exercice',
      when_field: null,
      when_value: null,
      field: 'Statut',
      value: 'En cours',
      only_from: [],
      reason: 'Utile.',
      ...extra,
    });
    const proposal = checked(
      setupProposalAnswer({
        automations: [
          rule({ only_from: ['À travailler', 'vide', 'Inconnu', 'En cours'] }),
          rule({ when_field: 'tempo', when_value: '120', field: 'statut', value: 'acquis' }),
          // A field without choices, a value it cannot hold, the same field watched and changed,
          // a type outside the space, the same rule again: left out.
          rule({ field: 'Tempo', value: '120' }),
          rule({ value: 'Fini' }),
          rule({ when_field: 'Statut', when_value: 'Acquis' }),
          rule({ on: 'Recette' }),
          rule({ only_from: ['vide'] }),
        ],
      }),
    );
    expect(proposal.automations).toEqual([
      {
        type_id: NEW_1,
        trigger: 'worked_on',
        when_field: null,
        when_value: null,
        field: 'statut',
        value: 'en_cours',
        only_from: ['a_travailler', null],
        reason: 'Utile.',
      },
    ]);
  });

  it('makes complete definitions, as the type editor would', () => {
    expect(checked(setupProposalAnswer())).toEqual({
      types: [
        {
          id: NEW_1,
          name: 'Exercice',
          icon: 'dumbbell',
          blocks: [],
          fields: [
            {
              key: 'statut',
              label: 'Statut',
              kind: 'status',
              options: [
                { value: 'a_travailler', label: 'À travailler' },
                { value: 'en_cours', label: 'En cours' },
                { value: 'acquis', label: 'Acquis' },
              ],
            },
            { key: 'tempo', label: 'Tempo', kind: 'number', unit: 'bpm', min: 40, max: 240 },
            { key: 'video', label: 'Vidéo', kind: 'youtube' },
          ],
          reason: 'Tu travailles des exercices de technique.',
        },
      ],
      reuse: [{ type_id: IDS.morceau, reason: 'Tes morceaux ont déjà leur type.' }],
      views: [],
      skills: [],
      training_formats: [],
      widgets: [],
      actions: [],
      automations: [],
    });
  });

  it('drops what does not hold', () => {
    const many = Array.from({ length: 14 }, (_, index) => writtenField(`Champ ${index}`, 'text'));
    const proposal = checked(
      setupProposalAnswer({
        types: [
          {
            name: '  Exercice  ',
            icon: 'unicorn',
            blocks: [],
            fields: [
              writtenField('Relation', 'relation'),
              writtenField('Partition', 'file'),
              writtenField('Niveau', 'status'),
              writtenField('Titre', 'text'),
              writtenField('Notes', 'long_text'),
              writtenField('Tempo', 'number', { unit: ' bpm ', min: 200, max: 40 }),
              writtenField('tempo', 'text'),
              writtenField('Lien', 'url', { unit: 'km', options: ['a'] }),
              writtenField('Main', 'select', { options: ['Droite', 'droite', ' ', 'Gauche'] }),
              ...many,
            ],
            reason: '  Pour la technique.  ',
          },
        ],
        reuse: [],
      }),
    );
    const [type] = proposal.types;
    expect(type).toMatchObject({ name: 'Exercice', icon: null, reason: 'Pour la technique.' });
    expect(type?.fields.slice(0, 3)).toEqual([
      { key: 'tempo', label: 'Tempo', kind: 'number', unit: 'bpm' },
      { key: 'lien', label: 'Lien', kind: 'url' },
      {
        key: 'main',
        label: 'Main',
        kind: 'select',
        options: [
          { value: 'droite', label: 'Droite' },
          { value: 'gauche', label: 'Gauche' },
        ],
      },
    ]);
    expect(type?.fields).toHaveLength(12);
  });

  it('marks the public values Claude may look up on the web, of a kind that holds one', () => {
    const proposal = checked(
      setupProposalAnswer({
        types: [
          {
            name: 'Jeu',
            icon: 'gamepad',
            blocks: [],
            fields: [
              writtenField('Durée moyenne', 'duration', { web: true }),
              writtenField('Prix', 'number', { unit: '€', web: true }),
              writtenField('Avis', 'long_text', { web: true }),
              writtenField('Ma note', 'rating20'),
            ],
            reason: 'Tes jeux.',
          },
        ],
        reuse: [],
      }),
    );
    expect(proposal.types[0]?.fields).toEqual([
      { key: 'duree_moyenne', label: 'Durée moyenne', kind: 'duration', web_fillable: true },
      { key: 'prix', label: 'Prix', kind: 'number', unit: '€', web_fillable: true },
      { key: 'avis', label: 'Avis', kind: 'long_text' },
      { key: 'ma_note', label: 'Ma note', kind: 'rating20' },
    ]);
  });

  it('uses again a type the user has instead of creating it twice', () => {
    const proposal = checked(
      setupProposalAnswer({
        types: [
          {
            name: ' morceau ',
            icon: 'music',
            blocks: [],
            fields: [writtenField('Capo', 'number')],
            reason: 'Tes morceaux.',
          },
        ],
        reuse: [
          { type: 't1', reason: 'Déjà là.' },
          { type: 't9', reason: 'Inconnu.' },
          { type: 't2', reason: 'Tes leçons.' },
        ],
      }),
    );
    expect(proposal).toEqual({
      types: [],
      reuse: [
        { type_id: IDS.morceau, reason: 'Déjà là.' },
        { type_id: IDS.lecon, reason: 'Tes leçons.' },
      ],
      views: [],
      skills: [],
      training_formats: [],
      widgets: [],
      actions: [],
      automations: [],
    });
  });

  it('keeps at most 5 new types, each once', () => {
    const names = ['Exercice', 'exercice', 'Leçon vidéo', 'Accord', 'Gamme', 'Partition', 'Ampli'];
    const proposal = checked(
      setupProposalAnswer({
        types: names.map((name) => ({ name, icon: 'music', blocks: [], fields: [], reason: '' })),
        reuse: [],
      }),
    );
    expect(proposal.types.map((type) => type.name)).toEqual([
      'Exercice',
      'Leçon vidéo',
      'Accord',
      'Gamme',
      'Partition',
    ]);
  });
});

describe('a mark out of 20', () => {
  it('is the kind of the app, even written as a number from 0 to 20', () => {
    const fields = checked(
      setupProposalAnswer({
        types: [
          {
            name: 'Jeu',
            icon: 'gamepad-2',
            blocks: [],
            fields: [
              writtenField('Note', 'number', { unit: '/20', min: 0, max: 20 }),
              writtenField('Avis', 'number', { unit: 'sur 20', max: 20 }),
              writtenField('Temps', 'number', { unit: 'h', min: 0, max: 20 }),
              writtenField('Niveau', 'number', { min: 1, max: 20 }),
            ],
            reason: '',
          },
        ],
        reuse: [],
      }),
    ).types[0]?.fields;
    expect(fields?.map((def) => def.kind)).toEqual(['rating20', 'rating20', 'number', 'number']);
  });
});

describe('the template of a type (spec 10.4)', () => {
  const written = (
    kind: string,
    more: Partial<Parameters<typeof checkBlocks>[0][number]> = {},
  ): Parameters<typeof checkBlocks>[0][number] => ({
    kind,
    title: '',
    columns: [],
    parts: [],
    line_label: null,
    text_label: null,
    repeats: false,
    durations: false,
    lines: [],
    cells: null,
    group: null,
    days: false,
    tempo: null,
    format: null,
    instrument: null,
    ...more,
  });

  it('keeps known blocks, set as the AI wrote them, empty to fill', () => {
    expect(
      checkBlocks([
        written('table', {
          title: ' Ingrédients ',
          columns: [
            { label: 'Quantité', kind: 'number', unit: ' g ' },
            { label: 'quantité', kind: 'text', unit: null },
            { label: 'Ingrédient', kind: 'date', unit: 'kg' },
            { label: ' ', kind: 'text', unit: null },
          ],
        }),
        written('steps', { title: 'Préparation', durations: true }),
        written('sections', {
          title: 'Structure',
          parts: ['Intro', 'Couplet', 'couplet', ' '],
          line_label: 'Rythme',
          text_label: ' ',
          repeats: true,
        }),
      ]),
    ).toEqual([
      {
        kind: 'table',
        config: {
          title: 'Ingrédients',
          columns: [
            { id: 'quantite', label: 'Quantité', kind: 'number', unit: 'g' },
            { id: 'ingredient', label: 'Ingrédient', kind: 'text', unit: null },
          ],
        },
        data: { rows: [] },
      },
      { kind: 'steps', config: { title: 'Préparation', durations: true }, data: { steps: [] } },
      {
        kind: 'sections',
        config: { title: 'Structure', line_label: 'Rythme', text_label: null, repeats: true },
        data: {
          sections: [
            { name: 'Intro', line: '', text: '', repeat: 1 },
            { name: 'Couplet', line: '', text: '', repeat: 1 },
          ],
        },
      },
    ]);
  });

  it('keeps a grid: lines with their sounds, cells and tempo held in bounds', () => {
    expect(
      checkBlocks([
        written('grid', {
          title: 'Rythme',
          lines: [
            { label: 'Charleston', sound: 'high' },
            { label: 'Caisse claire', sound: ' snap ' },
            { label: 'charleston', sound: 'low' },
            { label: 'Grosse caisse', sound: 'boom' },
          ],
          cells: 16,
          group: 4,
          tempo: 500,
        }),
        written('grid', {
          title: 'Semaine',
          lines: [{ label: 'Squat', sound: 'low' }],
          cells: null,
          days: true,
          tempo: null,
        }),
        written('grid', { title: 'Sans ligne' }),
      ]),
    ).toEqual([
      {
        kind: 'grid',
        config: {
          title: 'Rythme',
          rows: [
            { id: 'charleston', label: 'Charleston', sound: 'high' },
            { id: 'caisse-claire', label: 'Caisse claire', sound: 'snap' },
            { id: 'grosse-caisse', label: 'Grosse caisse', sound: null },
          ],
          cells: 16,
          group: 4,
          count: 'beats',
        },
        data: { tempo: 300, on: {} },
      },
      {
        kind: 'grid',
        config: {
          title: 'Semaine',
          rows: [{ id: 'squat', label: 'Squat', sound: null }],
          cells: 7,
          group: 7,
          count: 'days',
        },
        data: { tempo: 90, on: {} },
      },
    ]);
  });

  it('keeps a notation of a known format, its instrument for chords, its text empty', () => {
    expect(
      checkBlocks([
        written('notation', { title: 'Accords', format: 'chords', instrument: 'ukulele' }),
        written('notation', { title: 'Formules', format: ' formula ', instrument: 'banjo' }),
        written('notation', { title: 'Dessin', format: 'drawing' }),
      ]),
    ).toEqual([
      {
        kind: 'notation',
        config: { title: 'Accords', format: 'chords', instrument: 'ukulele' },
        data: { text: '' },
      },
      {
        kind: 'notation',
        config: { title: 'Formules', format: 'formula', instrument: 'guitar' },
        data: { text: '' },
      },
    ]);
  });

  it('drops an unknown kind, a table without columns and a repeated title', () => {
    expect(
      checkBlocks([
        written('chart', { title: 'Courbe' }),
        written('table', { title: 'Vide' }),
        written('steps', { title: 'Étapes' }),
        written('steps', { title: 'étapes' }),
        ...Array.from({ length: 8 }, (_, index) => written('steps', { title: `Liste ${index}` })),
      ]).map((block) => block.config.title),
    ).toEqual(['Étapes', 'Liste 0', 'Liste 1', 'Liste 2', 'Liste 3', 'Liste 4']);
  });

  it('tells the AI the template of the user’s types, to tell domains apart', () => {
    const template = {
      type: 'doc',
      content: [
        {
          type: 'configBlock',
          attrs: {
            kind: 'sections',
            config: {
              title: 'Structure',
              line_label: 'Accords',
              text_label: 'Paroles',
              repeats: true,
            },
            data: { sections: [] },
          },
        },
      ],
    };
    const { prompt, system } = buildProposalPrompt(
      { name: 'Batterie', description: null, answers: [] },
      { spaces: SPACES, types: TYPES.map((type) => ({ ...type, template })) },
    );
    expect(prompt).toContain('modèle de fiche : sections « Structure » (Accords, Paroles)');
    expect(system).toContain('« Morceau de batterie »');
  });

  it('makes a new type of one named like the user’s, when the AI set its own template', () => {
    const song = (blocks: ReturnType<typeof written>[]) =>
      checkProposal({
        answer: setupProposalAnswer({
          types: [{ name: 'Morceau', icon: 'music', fields: [], blocks, reason: '' }],
          reuse: [],
        }),
        types: TYPES,
        refs: new Map(),
        spaceName: 'Batterie',
      });
    const drums = song([written('sections', { title: 'Structure', line_label: 'Rythme' })]);
    expect(drums.types.map((type) => type.name)).toEqual(['Morceau (Batterie)']);
    expect(drums.reuse).toEqual([]);
    // Without a template of its own, the user's type is used again.
    const same = song([]);
    expect(same.types).toEqual([]);
    expect(same.reuse.map((item) => item.type_id)).toEqual([IDS.morceau]);
  });

  it('comes with each new type of the proposal', () => {
    const proposal = checkProposal({
      answer: setupProposalAnswer({
        types: [
          {
            name: 'Recette',
            icon: 'book-open',
            fields: [],
            blocks: [written('steps', { title: 'Préparation' })],
            reason: '',
          },
        ],
        reuse: [],
      }),
      types: [],
      refs: new Map(),
    });
    expect(proposal.types[0]?.blocks.map((block) => block.kind)).toEqual(['steps']);
  });
});

describe('checkProposal: links to an entry', () => {
  it('links to a type proposed, even after, or to one of the user’s', () => {
    const proposal = checked(
      setupProposalAnswer({
        types: [
          {
            name: 'Jeu',
            icon: 'gamepad-2',
            blocks: [],
            fields: [
              writtenField('Série', 'entry_ref', { target: ' série ' }),
              writtenField('Morceau favori', 'entry_ref', { target: 't1' }),
              writtenField('Leçon', 'entry_ref', { target: 'leçon' }),
              writtenField('Studio', 'entry_ref', { target: 'Studio' }),
              writtenField('Sans cible', 'entry_ref'),
            ],
            reason: '',
          },
          { name: 'Série', icon: 'library', blocks: [], fields: [], reason: '' },
        ],
        reuse: [],
      }),
    );
    expect(proposal.types.map((type) => type.id)).toEqual([NEW_1, NEW_2]);
    expect(proposal.types[0]?.fields).toEqual([
      { key: 'serie', label: 'Série', kind: 'entry_ref', ref_type_id: NEW_2 },
      {
        key: 'morceau_favori',
        label: 'Morceau favori',
        kind: 'entry_ref',
        ref_type_id: IDS.morceau,
      },
      { key: 'lecon', label: 'Leçon', kind: 'entry_ref', ref_type_id: IDS.lecon },
    ]);
  });

  it('links to the user’s type when the AI proposes it again under its name', () => {
    const proposal = checked(
      setupProposalAnswer({
        types: [
          {
            name: 'Album',
            icon: 'music',
            blocks: [],
            fields: [writtenField('Morceau', 'entry_ref', { target: 'Morceau' })],
            reason: '',
          },
          { name: 'Morceau', icon: 'music', blocks: [], fields: [], reason: 'Tes morceaux.' },
        ],
        reuse: [],
      }),
    );
    expect(proposal.types[0]?.fields[0]?.ref_type_id).toBe(IDS.morceau);
    expect(proposal.reuse).toEqual([{ type_id: IDS.morceau, reason: 'Tes morceaux.' }]);
  });
});

describe('checkProposal: views', () => {
  it('reads the settings of a view by the names of the fields', () => {
    const proposal = checked(
      setupProposalAnswer({
        views: [
          writtenView('Par statut', 'Exercice', {
            sort_field: 'tempo',
            sort_dir: 'desc',
            group_by: 'Statut',
            filters: [
              { field: 'Statut', op: 'is', value: 'À travailler, en cours, Inconnu' },
              { field: 'Tempo', op: 'gte', value: '60 bpm' },
              { field: 'Modifiée', op: 'gte', value: '2026-12-01' },
              { field: 'Titre', op: 'contains', value: 'gamme' },
              { field: 'Vidéo', op: 'not_empty', value: null },
            ],
            hidden: ['Vidéo', 'Titre', 'Inconnu'],
            reason: 'Tu vois où tu en es.',
          }),
          writtenView('Morceaux appris', 't1', {
            layout: 'gallery',
            filters: [{ field: 'Statut', op: 'is', value: 'Appris' }],
            cover: 'Image jointe',
          }),
          writtenView('Vidéos', 'Exercice', { layout: 'gallery', cover: null }),
        ],
      }),
    );
    expect(proposal.views).toEqual([
      {
        name: 'Par statut',
        layout: 'table',
        type_id: NEW_1,
        config: {
          sort: { key: 'tempo', dir: 'desc' },
          group_by: 'statut',
          filters: [
            { key: 'statut', op: 'is', value: ['a_travailler', 'en_cours'] },
            { key: 'tempo', op: 'gte', value: 60 },
            { key: '$updated', op: 'gte', value: '2026-12-01' },
            { key: '$title', op: 'contains', value: 'gamme' },
            { key: 'video', op: 'not_empty' },
          ],
          hidden: ['$created', 'video'],
          cover: null,
        },
        reason: 'Tu vois où tu en es.',
      },
      {
        name: 'Morceaux appris',
        layout: 'gallery',
        type_id: IDS.morceau,
        config: {
          sort: null,
          group_by: null,
          filters: [{ key: 'statut', op: 'is', value: ['appris'] }],
          hidden: ['$created'],
          cover: '$picture',
        },
        reason: '',
      },
      {
        name: 'Vidéos',
        layout: 'gallery',
        type_id: NEW_1,
        // Without a cover named, the first picture link or video of the type.
        config: { sort: null, group_by: null, filters: [], hidden: ['$created'], cover: 'video' },
        reason: '',
      },
    ]);
  });

  it('places a timeline or a calendar on a date, the creation date when none fits', () => {
    const proposal = checked(
      setupProposalAnswer({
        views: [
          writtenView('Frise', 'Exercice', {
            layout: 'timeline',
            group_by: 'Statut',
            date_field: 'Créée',
          }),
          writtenView('Calendrier', 'Exercice', { layout: 'calendar', date_field: 'Tempo' }),
        ],
      }),
    );
    expect(proposal.views.map((view) => [view.layout, view.config])).toEqual([
      [
        'timeline',
        {
          sort: null,
          group_by: null,
          filters: [],
          hidden: ['$created'],
          cover: null,
          date_by: '$created',
        },
      ],
      [
        'calendar',
        {
          sort: null,
          group_by: null,
          filters: [],
          hidden: ['$created'],
          cover: null,
          date_by: '$created',
        },
      ],
    ]);
  });

  it('proposes widgets on the sessions or on a type of the space, each once', () => {
    const widget = (
      kind: string,
      source: string | null,
      measure: string | null,
      period: string | null = null,
    ) => ({ kind, source, measure, period, title: '', reason: 'Utile.' });
    const proposal = checked(
      setupProposalAnswer({
        widgets: [
          widget('number', 'séances', 'durée', 'month'),
          widget('number', 'Séances', 'Durée', 'month'),
          widget('monthly', 'Exercice', 'Tempo'),
          widget('latest', 'Exercice', null),
          widget('number', 'Exercice', 'Statut', 'nope'),
          widget('skills', 'Exercice', 'durée'),
          widget('skills', null, null),
          widget('latest', 'Partition', null),
          widget('chart', 'séances', null),
        ],
      }),
    );
    const exercise = proposal.types[0]?.id;
    const widgets = proposal.widgets ?? [];
    expect(
      widgets.map(({ kind, source, measure, period }) => [kind, source, measure, period]),
    ).toEqual([
      ['number', '$sessions', '$duration', 'month'],
      ['monthly', exercise, 'tempo', 'all'],
      ['latest', exercise, '$count', 'all'],
      ['number', exercise, '$count', 'all'],
      ['skills', '$sessions', '$count', 'month'],
    ]);
    expect(widgets[0]).toMatchObject({ space_id: null, months: 6, count: 5 });
  });

  it('drops a view of a type outside the space, and settings that do not fit', () => {
    const proposal = checked(
      setupProposalAnswer({
        views: [
          writtenView('Leçons', 't2'),
          writtenView('Inconnue', 'Partition'),
          writtenView(' ', 'Exercice'),
          writtenView('Bizarre', 'Exercice', {
            layout: 'board',
            sort_field: 'Inconnu',
            group_by: 'Tempo',
            filters: [
              { field: 'Statut', op: 'contains', value: 'en' },
              { field: 'Tempo', op: 'gte', value: 'vite' },
              { field: 'Statut', op: 'is', value: 'Jamais' },
              { field: 'Inconnu', op: 'empty', value: null },
            ],
            cover: 'Vidéo',
          }),
          writtenView('bizarre', 'Exercice'),
        ],
      }),
    );
    expect(proposal.views).toEqual([
      {
        name: 'Bizarre',
        layout: 'table',
        type_id: NEW_1,
        config: { sort: null, group_by: null, filters: [], hidden: ['$created'], cover: null },
        reason: '',
      },
    ]);
  });

  it('keeps at most 6 views', () => {
    const proposal = checked(
      setupProposalAnswer({
        views: Array.from({ length: 8 }, (_, index) => writtenView(`Vue ${index}`, 'Exercice')),
      }),
    );
    expect(proposal.views).toHaveLength(6);
  });
});

const answered = (data: unknown) =>
  Promise.resolve({
    data,
    model: 'gemini-test-001',
    usage: { inputTokens: 300, outputTokens: 80 },
  });

describe('askSetupQuestions and proposeSetup', () => {
  it('asks the questions, and logs the call', async () => {
    const store = fakeStore();
    const ai = fakeAi(answered(setupQuestionsAnswer()));
    const { questions } = await askSetupQuestions({ ai, store, model: 'gemini-test' }, BASICS);
    expect(questions).toHaveLength(3);
    expect(questions[0]).toEqual({
      text: 'Que veux-tu suivre dans cet espace ?',
      examples: ['Des morceaux', 'Des exercices de technique', 'De la théorie'],
    });
    expect(ai.generateStructured.mock.calls[0]?.[0]?.prompt).toContain('« Guitare »');
    expect(store.logUsage).toHaveBeenCalledWith({
      feature: 'space_questions',
      model: 'gemini-test-001',
      inputTokens: 300,
      outputTokens: 80,
      ok: true,
    });
  });

  it('proposes from the user’s own types', async () => {
    const store = fakeStore();
    const proposal = await proposeSetup(
      { ai: fakeAi(answered(setupProposalAnswer())), store, model: 'gemini-test' },
      { ...BASICS, answers: ANSWERS },
    );
    expect(proposal.types.map((type) => type.name)).toEqual(['Exercice']);
    expect(proposal.reuse).toEqual([
      { type_id: IDS.morceau, reason: 'Tes morceaux ont déjà leur type.' },
    ]);
    expect(store.listTypes).toHaveBeenCalled();
    expect(store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'space_proposal', ok: true }),
    );
  });

  it('refuses an answer that does not hold, and logs it as failed', async () => {
    const store = fakeStore();
    await expect(
      askSetupQuestions(
        { ai: fakeAi(answered({ questions: [] })), store, model: 'gemini-test' },
        BASICS,
      ),
    ).rejects.toBeInstanceOf(SetupError);
    await expect(
      proposeSetup(
        { ai: fakeAi(answered({ types: 'Exercice' })), store, model: 'gemini-test' },
        { ...BASICS, answers: [] },
      ),
    ).rejects.toBeInstanceOf(SetupError);
    expect(store.logUsage.mock.calls.map(([record]) => record.ok)).toEqual([false, false]);
  });

  it('passes on a failure of the AI, logged with the configured model', async () => {
    const store = fakeStore();
    await expect(
      proposeSetup(
        { ai: fakeAi(Promise.reject(new AiQuotaError())), store, model: 'gemini-test' },
        { ...BASICS, answers: [] },
      ),
    ).rejects.toBeInstanceOf(AiQuotaError);
    expect(store.logUsage).toHaveBeenCalledWith({
      feature: 'space_proposal',
      model: 'gemini-test',
      inputTokens: 0,
      outputTokens: 0,
      ok: false,
    });
  });
});

describe('checkSkills', () => {
  const skill = (
    title: string,
    more: Partial<SetupProposalAnswer['skills'][number]> = {},
  ): SetupProposalAnswer['skills'][number] => ({
    title,
    items: [],
    part_of: null,
    after: [],
    reason: '',
    ...more,
  });

  it('builds the reference tree A2: units, things to know, prerequisites', () => {
    const skills = checkSkills(
      [
        skill('Kana', { items: ['Allongements', 'Combinaisons'] }),
        skill('Hiragana', { items: ['présentation'], part_of: 'Kana' }),
        skill('Katakana', {
          items: ['présentation', 'règles de katakanisation', 'noms propres étrangers'],
          part_of: 'kana',
          after: ['Hiragana'],
        }),
        skill('Kanji', { items: ['présentation', 'les deux lectures'], after: ['Kana'] }),
        skill('Bases', { items: ['romaji', 'arabiasuji', 'accents', 'la pause'] }),
      ],
      sequentialIds(),
    );
    const id = (title: string) => skills.find((one) => one.title === title)?.id;
    expect(skills.map((one) => one.title)).toEqual([
      'Kana',
      'Hiragana',
      'Katakana',
      'Kanji',
      'Bases',
    ]);
    expect(skills.find((one) => one.title === 'Katakana')).toMatchObject({
      items: ['présentation', 'règles de katakanisation', 'noms propres étrangers'],
      part_of: id('Kana'),
      after: [id('Hiragana')],
    });
    expect(skills.find((one) => one.title === 'Kanji')?.after).toEqual([id('Kana')]);
    expect(skills.find((one) => one.title === 'Bases')).toMatchObject({ part_of: null, after: [] });
  });

  it('drops repeats, unknown skills, links to itself and loops', () => {
    const skills = checkSkills(
      [
        skill('A', { items: ['un', 'Un', ' ', 'deux'], part_of: 'B', after: ['C', 'A', 'Z'] }),
        skill('a'),
        skill('B', { part_of: 'A', after: ['A'] }),
        skill('C', { part_of: 'C', after: ['B'] }),
        skill('  '),
      ],
      sequentialIds(),
    );
    const id = (title: string) => skills.find((one) => one.title === title)?.id;
    expect(skills.map((one) => one.title)).toEqual(['A', 'B', 'C']);
    expect(skills[0]).toMatchObject({ items: ['un', 'deux'], part_of: id('B'), after: [id('C')] });
    // B in A would loop with A in B; B before C would loop with C before A before B.
    expect(skills[1]).toMatchObject({ part_of: null, after: [id('A')] });
    expect(skills[2]).toMatchObject({ part_of: null, after: [] });
  });

  it('keeps at most 12 skills of 15 things to know', () => {
    const skills = checkSkills(
      Array.from({ length: 14 }, (_, index) =>
        skill(`Compétence ${index}`, {
          items: Array.from({ length: 20 }, (_, item) => `chose ${item}`),
        }),
      ),
      sequentialIds(),
    );
    expect(skills).toHaveLength(12);
    expect(skills[0]?.items).toHaveLength(15);
  });
});

describe('proposeTypeContents ("Proposer" in the type editor)', () => {
  const morceau = TYPES.find((type) => type.id === IDS.morceau);
  const field = (label: string, kind: string, target: string | null = null) => ({
    label,
    kind,
    options: [],
    unit: null,
    min: null,
    max: null,
    target,
  });
  const sections = {
    kind: 'sections',
    title: 'Structure',
    columns: [],
    parts: ['Intro', 'Refrain'],
    line_label: 'Accords',
    text_label: 'Paroles',
    repeats: true,
    durations: false,
    lines: [],
    cells: null,
    group: null,
    days: false,
    tempo: null,
    format: null,
    instrument: null,
  };

  it('tells the AI the type, its spaces, its fields and its blocks, with the same rules', () => {
    if (!morceau) throw new Error('no Morceau');
    const template = { type: 'doc', content: [blockNode(checkBlocks([sections])[0]!)] };
    const { system, prompt, schema, refs } = buildContentsPrompt(
      { ...morceau, template },
      { spaces: SPACES, types: TYPES },
    );
    expect(prompt).toContain('Type : « Morceau »');
    expect(prompt).toContain('Ses espaces : Guitare');
    expect(prompt).toContain('Capo (nombre)');
    expect(prompt).toContain('Son modèle de fiche : sections « Structure » (Accords, Paroles)');
    expect(prompt).toContain('t2 : Leçon');
    expect(refs.get('t2')).toBe(IDS.lecon);
    expect(system).toContain('Le modèle de fiche (blocks)');
    expect(system).toContain('rating20 : une note sur 20');
    expect(at(schema, ['properties', 'blocks', 'items', 'properties', 'kind'])?.enum).toEqual([
      'table',
      'sections',
      'steps',
      'grid',
      'notation',
    ]);
    expect(at(schema, ['properties', 'fields', 'items', 'properties', 'kind'])?.enum).toContain(
      'rating20',
    );
  });

  it('proposes checked fields and blocks, none the type has already, and logs the call', async () => {
    if (!morceau) throw new Error('no Morceau');
    const template = {
      type: 'doc',
      content: [blockNode(checkBlocks([{ ...sections, title: 'Paroles' }])[0]!)],
    };
    const store = fakeStore({ types: [{ ...morceau, template }, ...TYPES.slice(1)] });
    const answer = {
      fields: [
        field('Capo', 'number'),
        field('Difficulté', 'rating20'),
        field('Leçon liée', 'entry_ref', 't2'),
        field('Album', 'entry_ref', 't9'),
        field('Accordage', 'guitar_tuning'),
      ],
      blocks: [
        sections,
        { ...sections, title: 'Paroles' },
        { ...sections, kind: 'graph', title: 'Courbe' },
      ],
    };
    const result = await proposeTypeContents(
      { ai: fakeAi(answered(answer)), store, model: 'gemini-test' },
      { type_id: IDS.morceau },
    );
    expect(result.fields).toEqual([
      { key: 'difficulte', label: 'Difficulté', kind: 'rating20' },
      { key: 'lecon_liee', label: 'Leçon liée', kind: 'entry_ref', ref_type_id: IDS.lecon },
    ]);
    expect(result.blocks.map((block) => block.config.title)).toEqual(['Structure']);
    expect(store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'type_contents', ok: true }),
    );
  });

  it('refuses a type that is not the user’s, without asking the AI', async () => {
    const ai = fakeAi(answered({ fields: [], blocks: [] }));
    await expect(
      proposeTypeContents(
        { ai, store: fakeStore(), model: 'gemini-test' },
        { type_id: '00000000-0000-4000-8000-0000000000ff' },
      ),
    ).rejects.toBeInstanceOf(TypeNotFoundError);
    expect(ai.generateStructured).not.toHaveBeenCalled();
  });
});
