import type { AiProvider, TrainingAnswer, TrainingGenerateRequest } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import type { EntryAiDeps } from '../src/entry/ask';
import type { StoredEntry, StoredSkillItem } from '../src/librarian/store';
import {
  buildTrainingPrompt,
  checkTraining,
  generateTraining,
  loadTrainingContext,
  towardsTheLanguage,
} from '../src/training/generate';
import {
  CHORDS_ENTRY,
  CHORDS_ITEMS,
  CHORDS_SESSION,
  fakeStore,
  IDS,
  NOW,
  sequentialIds,
} from './fixtures';

const PARTICLES = '00000000-0000-4000-8000-000000000101';
const WA = '00000000-0000-4000-8000-000000000102';
const GA = '00000000-0000-4000-8000-000000000103';
const LESSON = '00000000-0000-4000-8000-000000000104';
const COURSE = '00000000-0000-4000-8000-000000000105';
const PDF = '00000000-0000-4000-8000-000000000106';

const PARTICLES_ENTRY: StoredEntry = {
  ...CHORDS_ENTRY,
  id: PARTICLES,
  title: 'Particules',
  fields: { level: 2 },
  content_text: 'は marque le thème, が le sujet.',
  space_ids: [IDS.japonais],
};
const PARTICLE_ITEMS: StoredSkillItem[] = [
  { id: WA, label: 'La particule は', done: true },
  { id: GA, label: 'La particule が', done: false },
];

const TRANSCRIPT = {
  id: '00000000-0000-4000-8000-000000000107',
  entry_id: LESSON,
  name: 'Leçon 4',
  duration_s: 600,
  status: 'done',
  done_s: 600,
  language: 'fr',
  segments: [{ start_s: 75, end_s: 90, text: 'が montre qui fait l’action : 猫が寝る.' }],
};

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

function particlesStore() {
  return fakeStore({
    entry: PARTICLES_ENTRY,
    skillItems: { [PARTICLES]: PARTICLE_ITEMS },
    resources: [
      {
        item_id: GA,
        entry_id: LESSON,
        entry_title: 'Leçon 4 : が',
        entry_text: 'Description de la vidéo sur が.',
        file_id: null,
        file_name: null,
        page: null,
      },
      {
        item_id: GA,
        entry_id: COURSE,
        entry_title: 'Cours',
        entry_text: '',
        file_id: PDF,
        file_name: 'cours.pdf',
        page: 4,
      },
    ],
    transcripts: { [LESSON]: [TRANSCRIPT] },
    filePages: [{ file_id: PDF, page: 4, text: 'Exercices : complète avec は ou が.' }],
    past: {
      [PARTICLES]: [{ kind: 'mcq', prompt: 'Quelle particule marque le thème ?', result: 'wrong' }],
    },
    profile: 'Japonais depuis trois mois.',
  });
}

function deps(
  ai: AiProvider,
  store = particlesStore(),
): EntryAiDeps & {
  store: ReturnType<typeof fakeStore>;
} {
  return { ai, store, model: 'gemini-test', newId: sequentialIds() };
}

function request(overrides: Partial<TrainingGenerateRequest> = {}): TrainingGenerateRequest {
  return {
    space_id: IDS.japonais,
    skill_id: PARTICLES,
    entry_id: null,
    item_id: null,
    format: 'mcq',
    count: 5,
    difficulty: 'medium',
    request: null,
    now: NOW,
    ...overrides,
  };
}

type Exercise = TrainingAnswer['exercises'][number];

function exercise(overrides: Partial<Exercise> = {}): Exercise {
  return {
    prompt: 'Quelle particule marque le sujet dans 猫___寝る ?',
    choices: ['が', 'は', 'を'],
    answer: 'が',
    rubric: '',
    explanation: 'が montre qui fait l’action.',
    targets: ['i1'],
    sources: ['s2'],
    general: false,
    ...overrides,
  };
}

describe('a training written by the AI: what it reads (spec 8.10)', () => {
  it('gives the skill, its things to know (the open ones first), its lessons, pages and past exercises', async () => {
    const context = await loadTrainingContext(deps(answering(null)), request());
    const { prompt, system, items, passages, knowledge } = buildTrainingPrompt(context);

    expect(knowledge).toBe('base');
    expect(system).toContain('mode base');
    expect(system).toContain('des QCM');
    expect(prompt).toContain(
      'sa compétence « Particules » (espace : « Japonais »). Son niveau : En cours.',
    );
    expect(prompt).toContain('- i1 : « La particule が »\n- i2 : « La particule は » (cochée)');
    expect(items.get('i1')?.id).toBe(GA);
    expect(prompt).toContain('[s1] Particules\n<<<\nは marque le thème, が le sujet.\n>>>');
    expect(prompt).toContain(
      '[s3] Leçon 4 : が, 1:15\n<<<\nが montre qui fait l’action : 猫が寝る.\n>>>',
    );
    expect(prompt).toContain('[s4] cours.pdf, p. 4');
    expect(passages.get('s4')?.citation).toEqual({
      entry_id: COURSE,
      label: 'cours.pdf, p. 4',
      file_id: PDF,
      page: 4,
    });
    expect(passages.get('s3')?.citation.start_s).toBe(75);
    expect(prompt).toContain('- « Quelle particule marque le thème ? » : raté');
    expect(prompt).toContain('5 exercices, difficulté moyenne');
    expect(prompt).toContain('Japonais depuis trois mois.');
  });

  it('aims first at the thing to know asked for, and passes on the free request', async () => {
    const context = await loadTrainingContext(
      deps(answering(null)),
      request({ item_id: WA, request: 'des phrases du quotidien' }),
    );
    const { prompt } = buildTrainingPrompt(context);
    expect(prompt).toContain('- i1 : « La particule は » (cochée)');
    expect(prompt).toContain("Vise d'abord « La particule は ».");
    expect(prompt).toContain('Sa demande libre : « des phrases du quotidien »');
  });

  it('asks for a practical challenge with general knowledge, labelled (mode base_general)', async () => {
    const store = fakeStore({
      entry: CHORDS_ENTRY,
      links: [CHORDS_SESSION],
      skillItems: { [IDS.accords]: CHORDS_ITEMS },
    });
    const context = await loadTrainingContext(
      deps(answering(null), store),
      request({ space_id: IDS.guitare, skill_id: IDS.accords, format: 'practical', count: 1 }),
    );
    const { prompt, system, knowledge } = buildTrainingPrompt(context);
    expect(knowledge).toBe('base_general');
    expect(system).toContain('mode base_general');
    expect(system).toContain('des défis pratiques');
    expect(prompt).toContain('Je bloque encore sur le passage Em7 → G.');
    // An untitled session is named by its day.
    expect(prompt).toContain('] Séance du 12 décembre');
    expect(prompt).toContain('1 exercice, difficulté');
  });

  it('falls back on general knowledge when the base holds nothing to read', async () => {
    const store = fakeStore({ entry: CHORDS_ENTRY, skillItems: { [IDS.accords]: CHORDS_ITEMS } });
    const context = await loadTrainingContext(
      deps(answering(null), store),
      request({ space_id: IDS.guitare, skill_id: IDS.accords }),
    );
    expect(buildTrainingPrompt(context).knowledge).toBe('base_general');
  });

  it('reads an entry: its fields and notes, its pages, its transcript, the things to know it teaches', async () => {
    const lesson: StoredEntry = {
      ...PARTICLES_ENTRY,
      id: LESSON,
      title: 'Leçon 4 : が',
      type_name: 'Leçon vidéo',
      system_kind: null,
      fields: {},
      content_text: 'Description de la vidéo sur が.',
    };
    const base = fakeStore({
      entry: lesson,
      resources: [
        {
          item_id: GA,
          entry_id: LESSON,
          entry_title: lesson.title,
          entry_text: lesson.content_text,
          file_id: null,
          file_name: null,
          page: null,
        },
      ],
      items: [{ ...PARTICLE_ITEMS[1]!, skill_id: PARTICLES }],
      transcripts: { [LESSON]: [TRANSCRIPT] },
    });
    const context = await loadTrainingContext(
      deps(answering(null), base),
      request({ skill_id: null, entry_id: LESSON, format: 'flashcard' }),
    );
    const { prompt, items } = buildTrainingPrompt(context);
    expect(prompt).toContain('sa fiche « Leçon 4 : が » (Leçon vidéo)');
    expect(items.get('i1')?.id).toBe(GA);
    expect(prompt).toContain('[s1] Leçon 4 : が\n<<<\nDescription de la vidéo sur が.');
    expect(prompt).toContain('[s2] Leçon 4 : が, 1:15');
  });

  it('refuses a training as target, or an entry in the trash', async () => {
    const store = fakeStore({
      entry: { ...PARTICLES_ENTRY, system_kind: 'training' },
    });
    await expect(
      loadTrainingContext(deps(answering(null), store), request()),
    ).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('a training written by the AI: what is kept', () => {
  async function promptFor(overrides: Partial<TrainingGenerateRequest> = {}) {
    const context = await loadTrainingContext(deps(answering(null)), request(overrides));
    return { context, prompt: buildTrainingPrompt(context) };
  }

  it('keeps a question with its right choice, shuffled, with its things to know and citations', async () => {
    const { context, prompt } = await promptFor();
    const kept = checkTraining(
      { title: 'Les particules', exercises: [exercise()] },
      prompt,
      context,
      () => 0,
    );
    expect(kept.knowledge).toBe('base');
    expect(kept.title).toBe('Les particules');
    const [item] = kept.items;
    expect(item?.kind).toBe('mcq');
    expect(item?.prompt.choices?.[item.expected.choice ?? -1]).toBe('が');
    expect(item?.prompt.choices).toHaveLength(3);
    expect(item?.targets).toEqual([GA]);
    expect(item?.citations?.[0]?.label).toBe('Leçon 4 : が');
    expect(item?.expected.explanation).toBe('が montre qui fait l’action.');
    expect(item?.prompt.general).toBeUndefined();
  });

  it('drops a question without its right choice, a repeat, one from general knowledge in mode base, one resting on nothing', async () => {
    const { context, prompt } = await promptFor();
    const kept = checkTraining(
      {
        title: '',
        exercises: [
          exercise({ answer: 'に' }),
          exercise({ choices: ['が'] }),
          exercise({ general: true, prompt: 'Une autre' }),
          exercise({ targets: [], sources: ['s99'], prompt: 'Sans appui' }),
          exercise(),
          exercise(),
        ],
      },
      prompt,
      context,
    );
    expect(kept.items).toHaveLength(1);
    expect(kept.title).toBe('QCM : Particules');
  });

  it('stops at the number asked, and a training with nothing left is a bad answer', async () => {
    const { context, prompt } = await promptFor({ count: 2 });
    const many = checkTraining(
      {
        title: 'T',
        exercises: ['A', 'B', 'C'].map((text) => exercise({ prompt: text })),
      },
      prompt,
      context,
    );
    expect(many.items.map((item) => item.prompt.text)).toEqual(['A', 'B']);
    expect(() => checkTraining({ title: 'T', exercises: [] }, prompt, context)).toThrow();
  });

  it('keeps flashcards and challenges with their answer; a challenge says what success looks like', async () => {
    const cards = await promptFor({ format: 'flashcard' });
    const card = checkTraining(
      { title: 'Cartes', exercises: [exercise({ choices: [], prompt: '猫', answer: 'chat' })] },
      cards.prompt,
      cards.context,
    ).items[0];
    expect(card).toMatchObject({
      kind: 'flashcard',
      prompt: { text: '猫' },
      expected: { answer: 'chat' },
    });

    const store = fakeStore({ entry: CHORDS_ENTRY, skillItems: { [IDS.accords]: CHORDS_ITEMS } });
    const context = await loadTrainingContext(
      deps(answering(null), store),
      request({
        space_id: IDS.guitare,
        skill_id: IDS.accords,
        item_id: IDS.em7,
        format: 'practical',
      }),
    );
    const prompt = buildTrainingPrompt(context);
    const challenge = checkTraining(
      {
        title: 'Em7 → G',
        exercises: [
          exercise({
            prompt: 'Enchaîne Em7 → G 20 fois à 70 bpm.',
            choices: [],
            answer: '20 fois sans t’arrêter.',
            targets: [],
            sources: [],
            general: true,
          }),
        ],
      },
      prompt,
      context,
    );
    expect(challenge.knowledge).toBe('base_general');
    expect(challenge.items[0]).toMatchObject({
      kind: 'practical',
      prompt: { text: 'Enchaîne Em7 → G 20 fois à 70 bpm.', general: true },
      expected: { answer: '20 fois sans t’arrêter.' },
      rubric: '20 fois sans t’arrêter.',
      // The thing to know asked for, since the AI named none.
      targets: [IDS.em7],
    });
  });

  it('keeps a sentence to translate with its model answer and its rubric, in mode base', async () => {
    const { context, prompt } = await promptFor({ format: 'translation' });
    expect(prompt.knowledge).toBe('base');
    expect(prompt.system).toContain('des phrases à traduire');
    const training = checkTraining(
      {
        title: 'Phrases avec が',
        exercises: [
          exercise({
            prompt: 'Traduis : le chat dort.',
            choices: [],
            answer: 'ねこがねる',
            rubric: 'が après ねこ ; 猫が寝る accepté.',
          }),
          // A question of the course in place of a translation: dropped.
          exercise({
            prompt: 'Quel est le nom du tableau des hiragana le plus utilisé ?',
            choices: [],
            answer: 'Le gojūon',
          }),
          // The other way round, from Japanese to French: turned round.
          exercise({
            prompt: 'Traduis : わたしは がくせいです',
            choices: [],
            answer: 'Moi, je suis étudiant.',
          }),
        ],
      },
      prompt,
      context,
    );
    expect(training.items).toHaveLength(2);
    expect(training.items[1]).toMatchObject({
      prompt: { text: 'Traduis : Moi, je suis étudiant.' },
      expected: { answer: 'わたしは がくせいです' },
    });
    expect(towardsTheLanguage('Traduis : el perro come.', 'le chien mange')).toEqual({
      text: 'Traduis : el perro come.',
      answer: 'le chien mange',
    });
    expect(training.items[0]).toMatchObject({
      kind: 'translation',
      prompt: { text: 'Traduis : le chat dort.' },
      expected: { answer: 'ねこがねる', explanation: 'が montre qui fait l’action.' },
      rubric: 'が après ねこ ; 猫が寝る accepté.',
      targets: [GA],
    });
  });
});

describe('a training written by the AI: the call', () => {
  it('makes one call, logged, and returns the training to start', async () => {
    const ai = answering({ title: 'Les particules', exercises: [exercise()] });
    const d = deps(ai);
    const training = await generateTraining(d, request(), () => 0.5);
    expect(ai.generateStructured).toHaveBeenCalledTimes(1);
    expect(training.items).toHaveLength(1);
    expect(d.store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'training', ok: true }),
    );
  });

  it('a bad answer is logged and refused', async () => {
    const d = deps(answering({ title: 'x', exercises: [exercise({ answer: 'に' })] }));
    await expect(generateTraining(d, request())).rejects.toMatchObject({ code: 'bad_answer' });
    expect(d.store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'training', ok: false }),
    );
  });
});
