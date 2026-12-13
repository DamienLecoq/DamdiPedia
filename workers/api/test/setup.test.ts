import {
  EDITABLE_FIELD_KINDS,
  TYPE_ICON_NAMES,
  type AiProvider,
  type GenerateStructuredInput,
  type GenerateStructuredResult,
  type SetupProposalAnswer,
} from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { AiQuotaError } from '../src/ai/errors';
import { checkProposal, checkQuestions } from '../src/setup/check';
import { buildProposalPrompt, buildQuestionsPrompt } from '../src/setup/prompt';
import { askSetupQuestions, proposeSetup, SetupError } from '../src/setup/run';
import {
  fakeStore,
  IDS,
  setupProposalAnswer,
  setupQuestionsAnswer,
  SPACES,
  TYPES,
  writtenField,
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

function checked(answer: SetupProposalAnswer) {
  const { refs } = buildProposalPrompt(
    { ...BASICS, answers: [] },
    { spaces: SPACES, types: TYPES },
  );
  return checkProposal({ answer, types: TYPES, refs });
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
      [...EDITABLE_FIELD_KINDS],
    );
    expect(at(schema, REUSE_TYPE)?.enum).toEqual(['t1', 't2']);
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

describe('checkProposal', () => {
  it('makes complete definitions, as the type editor would', () => {
    expect(checked(setupProposalAnswer())).toEqual({
      types: [
        {
          name: 'Exercice',
          icon: 'dumbbell',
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
            fields: [
              writtenField('Relation', 'relation'),
              writtenField('Accords', 'chords'),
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

  it('uses again a type the user has instead of creating it twice', () => {
    const proposal = checked(
      setupProposalAnswer({
        types: [
          {
            name: ' morceau ',
            icon: 'music',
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
    });
  });

  it('keeps at most 5 new types, each once', () => {
    const names = ['Exercice', 'exercice', 'Leçon vidéo', 'Accord', 'Gamme', 'Partition', 'Ampli'];
    const proposal = checked(
      setupProposalAnswer({
        types: names.map((name) => ({ name, icon: 'music', fields: [], reason: '' })),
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

describe('askSetupQuestions and proposeSetup', () => {
  const answered = (data: unknown) =>
    Promise.resolve({
      data,
      model: 'gemini-test-001',
      usage: { inputTokens: 300, outputTokens: 80 },
    });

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
