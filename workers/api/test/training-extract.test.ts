import type {
  AiProvider,
  TrainingExtractAnswer,
  TrainingGenerateRequest,
} from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import type { EntryAiDeps } from '../src/entry/ask';
import type { SourcePage, StoredEntry } from '../src/librarian/store';
import {
  buildExtractPrompt,
  checkExtract,
  keepLines,
  loadExtractContext,
} from '../src/training/extract';
import { generateTraining } from '../src/training/generate';
import { CHORDS_ENTRY, fakeStore, IDS, NOW, sequentialIds } from './fixtures';

const SHEET = '00000000-0000-4000-8000-000000000201';
const PDF = '00000000-0000-4000-8000-000000000202';
const OTHER = '00000000-0000-4000-8000-000000000203';
const GA = '00000000-0000-4000-8000-000000000204';
const PARTICLES = '00000000-0000-4000-8000-000000000205';

const SHEET_ENTRY: StoredEntry = {
  ...CHORDS_ENTRY,
  id: SHEET,
  title: 'Fiche 3 : les particules',
  type_name: 'Ressource',
  system_kind: null,
  fields: {},
  content_text: '',
  space_ids: [IDS.japonais],
};

function page(number: number, text: string, fileId = PDF): SourcePage {
  return { file_id: fileId, file_name: 'fiche-3.pdf', kind: 'pdf', page: number, text };
}

const PAGES = [
  page(1, 'Exercice 1. Complète avec は ou が.\na) ねこ___ねる\nb) わたし___がくせいです'),
  page(2, 'Exercice 2. Traduis.\na) Le chat dort.'),
  page(3, 'Notes de cours, sans exercice.'),
  page(4, 'Corrigé\n1 a) が  b) は\n2 a) ねこがねる'),
];

function store(overrides: Parameters<typeof fakeStore>[0] = {}) {
  return fakeStore({
    entry: SHEET_ENTRY,
    pages: { [SHEET]: PAGES },
    items: [{ id: GA, label: 'La particule が', done: false, skill_id: PARTICLES }],
    resources: [
      {
        item_id: GA,
        entry_id: SHEET,
        entry_title: SHEET_ENTRY.title,
        entry_text: '',
        file_id: null,
        file_name: null,
        page: null,
      },
    ],
    past: {
      [SHEET]: [
        { kind: 'open', prompt: 'Complète avec は ou が : ねこ___ねる', result: 'correct' },
      ],
    },
    profile: 'Japonais depuis trois mois.',
    ...overrides,
  });
}

function answering(data: unknown) {
  return {
    generateText: vi.fn(),
    generateStructured: vi.fn((_input: { prompt: string; system?: string }) =>
      Promise.resolve({
        data,
        model: 'gemini-test-001',
        usage: { inputTokens: 10, outputTokens: 5 },
      }),
    ),
  } satisfies AiProvider;
}

function deps(ai: AiProvider, s = store()): EntryAiDeps & { store: ReturnType<typeof fakeStore> } {
  return { ai, store: s, model: 'gemini-test', newId: sequentialIds() };
}

function request(overrides: Partial<TrainingGenerateRequest> = {}): TrainingGenerateRequest {
  return {
    space_id: IDS.japonais,
    skill_id: null,
    entry_id: SHEET,
    item_id: null,
    format: 'open',
    count: 10,
    difficulty: 'medium',
    request: null,
    file_id: PDF,
    page_from: null,
    page_to: null,
    now: NOW,
    ...overrides,
  };
}

type Exercise = TrainingExtractAnswer['exercises'][number];

function exercise(overrides: Partial<Exercise> = {}): Exercise {
  return {
    label: 'Exercice 1 a',
    page: 1,
    kind: 'open',
    prompt: 'Complète avec は ou が : ねこ___ねる',
    choices: [],
    answer: 'が',
    from_key: true,
    rubric: 'が : c’est le chat qui dort.',
    explanation: '',
    targets: ['i1'],
    ...overrides,
  };
}

describe('a training from the exercises of a document: what it reads', () => {
  it('gives the pages of the file with their number, the things to know and what was done', async () => {
    const context = await loadExtractContext(deps(answering(null)), request());
    const { prompt, system, items } = buildExtractPrompt(context);
    expect(system).toContain('recopier les exercices du document, pas en inventer');
    expect(prompt).toContain(
      'Le document : « fiche-3.pdf », importé sur sa fiche « Fiche 3 : les particules »',
    );
    expect(prompt).toContain('[p1]\n<<<\nExercice 1. Complète avec は ou が.\na) ねこ___ねる\n');
    expect(prompt).toContain('[p4]');
    expect(items.get('i1')?.id).toBe(GA);
    expect(prompt).toContain('« Complète avec は ou が : ねこ___ねる » : réussi');
    expect(prompt).toContain('Sa demande : 10 exercices au plus');
  });

  it('reads the pages chosen, and the pages of the key outside them', async () => {
    const d = deps(answering(null));
    const context = await loadExtractContext(d, request({ page_from: 1, page_to: 2 }));
    expect(context.pages.map((p) => p.page)).toEqual([1, 2]);
    expect(context.keyPages.map((p) => p.page)).toEqual([4]);
    const { prompt } = buildExtractPrompt(context);
    expect(prompt).toContain('semblent contenir le corrigé');
    expect(prompt).not.toContain('Notes de cours');
  });

  it('refuses a file of another entry, a skill as target, and pages with nothing on them', async () => {
    const d = deps(answering(null));
    await expect(loadExtractContext(d, request({ file_id: OTHER }))).rejects.toMatchObject({
      code: 'not_found',
    });
    const skill = deps(answering(null), store({ entry: { ...SHEET_ENTRY, system_kind: 'skill' } }));
    await expect(loadExtractContext(skill, request())).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      loadExtractContext(d, request({ page_from: 9, page_to: 12 })),
    ).rejects.toMatchObject({ code: 'no_exercises' });
  });

  it('keeps the lines of a page and cuts it', () => {
    expect(keepLines('  a)  un \n\n\n\n b) deux  ', 100)).toBe('a) un\n\nb) deux');
    expect(keepLines('abcdef', 4)).toBe('abc…');
  });
});

describe('a training from the exercises of a document: what is kept', () => {
  async function prepared() {
    const context = await loadExtractContext(deps(answering(null)), request());
    return { context, prompt: buildExtractPrompt(context) };
  }

  it('keeps each exercise in its form, with its number, its page and where its answer comes from', async () => {
    const { context, prompt } = await prepared();
    const training = checkExtract(
      {
        title: 'Fiche 3',
        exercises: [
          exercise({
            label: 'Exercice 1 b',
            prompt: 'Complète : わたし___がくせいです',
            answer: 'は',
          }),
          exercise({
            label: 'Exercice 2 a',
            page: 2,
            kind: 'translation',
            prompt: 'Traduis : Le chat dort.',
            answer: 'ねこがねる',
          }),
          exercise({
            label: 'Q5',
            page: 3,
            kind: 'mcq',
            prompt: 'Quelle particule marque le thème ?',
            choices: ['が', 'は', 'を'],
            answer: 'b',
            from_key: false,
          }),
        ],
      },
      prompt,
      context,
    );
    expect(training?.knowledge).toBe('base');
    expect(training?.items).toHaveLength(3);
    expect(training?.items[0]).toMatchObject({
      kind: 'open',
      prompt: { text: 'Complète : わたし___がくせいです', label: 'Exercice 1 b' },
      expected: { answer: 'は', answer_source: 'document' },
      rubric: 'が : c’est le chat qui dort.',
      targets: [GA],
      citations: [{ entry_id: SHEET, label: 'fiche-3.pdf, p. 1', file_id: PDF, page: 1 }],
    });
    expect(training?.items[1]).toMatchObject({
      kind: 'translation',
      prompt: { label: 'Exercice 2 a' },
    });
    // The letter of the key names the choice; the document's order is kept.
    expect(training?.items[2]).toMatchObject({
      kind: 'mcq',
      prompt: { choices: ['が', 'は', 'を'], label: 'Q5' },
      expected: { choice: 1, answer_source: 'ai' },
    });
  });

  it('puts the exercises not done first, and stops at the number asked', async () => {
    const { context, prompt } = await prepared();
    const training = checkExtract(
      {
        title: '',
        exercises: [
          exercise(),
          exercise({
            label: 'Exercice 1 b',
            prompt: 'Complète : わたし___がくせいです',
            answer: 'は',
          }),
        ],
      },
      prompt,
      { ...context, request: { ...context.request, count: 1 } },
    );
    expect(training?.items.map((item) => item.prompt.label)).toEqual(['Exercice 1 b']);
    expect(training?.title).toBe('Exercices : fiche-3.pdf');
  });

  it('drops a question without its right choice, an exercise without answer, a repeat; a page made up cites the file', async () => {
    const { context, prompt } = await prepared();
    const training = checkExtract(
      {
        title: 'x',
        exercises: [
          exercise({ kind: 'mcq', choices: ['が', 'は'], answer: 'に' }),
          exercise({ answer: ' ' }),
          exercise({ page: 42 }),
          exercise({ page: 42 }),
        ],
      },
      prompt,
      context,
    );
    expect(training?.items).toHaveLength(1);
    expect(training?.items[0]?.citations).toEqual([
      { entry_id: SHEET, label: 'fiche-3.pdf', file_id: PDF },
    ]);
    expect(checkExtract({ title: 'x', exercises: [] }, prompt, context)).toBeNull();
  });
});

describe('a training from the exercises of a document: the call', () => {
  it('is what « S’entraîner » does with a file, in one call logged', async () => {
    const ai = answering({ title: 'Fiche 3', exercises: [exercise()] });
    const d = deps(ai);
    const training = await generateTraining(d, request());
    expect(ai.generateStructured).toHaveBeenCalledTimes(1);
    expect(ai.generateStructured.mock.calls[0]?.[0].prompt).toContain('[p1]');
    expect(training.items[0]?.prompt.label).toBe('Exercice 1 a');
    expect(d.store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'training', ok: true }),
    );
  });

  it('says when the pages hold no exercise', async () => {
    const d = deps(answering({ title: 'x', exercises: [] }));
    await expect(generateTraining(d, request())).rejects.toMatchObject({ code: 'no_exercises' });
  });
});
