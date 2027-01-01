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

function particlesStore(transcript = TRANSCRIPT) {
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
    transcripts: { [LESSON]: [transcript] },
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
    targets: ['i2'],
    sources: ['s2'],
    general: false,
    ...overrides,
  };
}

describe('a training written by the AI: what it reads (spec 8.10)', () => {
  it('gives the skill, its things to know (in their order), its lessons, pages and past exercises', async () => {
    const context = await loadTrainingContext(deps(answering(null)), request());
    const { prompt, system, items, passages, knowledge } = buildTrainingPrompt(context);

    expect(knowledge).toBe('base');
    expect(system).toContain('mode base');
    expect(system).toContain('des QCM');
    expect(prompt).toContain(
      'sa compétence « Particules » (espace : « Japonais »). Son niveau : En cours.',
    );
    expect(prompt).toContain('- i1 : « La particule は » (cochée)\n- i2 : « La particule が »');
    expect(items.get('i2')?.id).toBe(GA);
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
    // The transcript too: the source of an exercise leads to the moment.
    expect(passages.get('s3')?.citation).toEqual({
      entry_id: LESSON,
      label: 'Leçon 4 : が, 1:15',
      transcript_id: TRANSCRIPT.id,
      start_s: 75,
    });
    expect(prompt).toContain('- « Quelle particule marque le thème ? » : raté');
    expect(prompt).toContain('5 exercices, difficulté moyenne');
    expect(prompt).toContain('Japonais depuis trois mois.');
  });

  it('keeps the list in its order, reads first what teaches the open ones, and labels what nothing teaches', async () => {
    // お and し missed, the others checked: were they put first, the AI could take お for the one
    // that comes just before し (the false flashcard of 2026-12-31).
    const kana = ['え', 'お', 'か', 'し'].map((label, n) => ({
      id: `00000000-0000-4000-8000-00000000020${n}`,
      label,
      done: label === 'え' || label === 'か',
    }));
    const base = {
      entry: { ...PARTICLES_ENTRY, content_text: '' },
      skillItems: { [PARTICLES]: kana },
      links: [
        {
          entry_id: IDS.session,
          kind: 'evidence_for',
          outgoing: false,
          title: '',
          type_id: '00000000-0000-4000-8000-0000000000e9',
          fields: { date: '2026-12-31' },
          excerpt: 'Entraînement « Lecture : Hiragana » : 2 sur 4. À revoir : お, し.',
        },
      ],
    };
    const read = async (
      store: ReturnType<typeof fakeStore>,
      overrides: Partial<TrainingGenerateRequest> = {},
    ) =>
      buildTrainingPrompt(
        await loadTrainingContext(
          deps(answering(null), store),
          request({ format: 'flashcard', difficulty: 'hard', ...overrides }),
        ),
      );

    // A session says what was done, it teaches nothing: general knowledge, labelled.
    const bare = await read(fakeStore(base));
    expect(bare.prompt).toContain(
      '- i1 : « え » (cochée)\n- i2 : « お »\n- i3 : « か » (cochée)\n- i4 : « し »',
    );
    expect(bare.prompt).toContain('À revoir : お, し.');
    expect(bare.knowledge).toBe('base_general');
    // Nothing but names: a thing and what it means, the difficulty chooses which way.
    expect(bare.namesOnly).toBe(true);
    expect(bare.system).toContain('Des noms seulement');
    expect(bare.prompt).toContain(
      'difficulté difficile : donne ce que la chose veut dire, demande la chose.',
    );
    // Each thing twice at most, one way then the other.
    expect(bare.prompt).toContain('Sa demande : 5 exercices');
    const many = await read(fakeStore(base), { count: 10 });
    expect(many.prompt).toContain('Sa demande : 8 exercices');
    // The choices of a question come from the list too.
    expect(bare.system).not.toContain('choices : la bonne réponse');
    const mcq = await read(fakeStore(base), { format: 'mcq' });
    expect(mcq.system).toContain('choices : la bonne réponse');
    // An open question is corrected with its rubric: it keeps free rein.
    const open = await read(fakeStore(base), { format: 'open' });
    expect(open.namesOnly).toBe(false);
    expect(open.system).not.toContain('Des noms seulement');

    // A lesson for each: that of し is read before that of え, and the base is enough.
    const lessons = [kana[0]!, kana[3]!].map((item, n) => ({
      item_id: item.id,
      entry_id: `00000000-0000-4000-8000-00000000030${n}`,
      entry_title: `Leçon ${item.label}`,
      entry_text: `Comment lire ${item.label}.`,
      file_id: null,
      file_name: null,
      page: null,
    }));
    const taught = await read(fakeStore({ ...base, resources: lessons }));
    expect(taught.passages.get('s1')?.citation.label).toBe('Leçon し');
    expect(taught.passages.get('s2')?.citation.label).toBe('Leçon え');
    expect(taught.knowledge).toBe('base');
    expect(taught.namesOnly).toBe(false);
    expect(taught.system).not.toContain('Des noms seulement');
    expect(taught.prompt).toContain('difficulté difficile : combiner plusieurs notions');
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

  it('cuts its recordings in moments under a minute, each with its transcript, nothing lost', async () => {
    // Two recordings of one lesson: a sentence every five seconds, a hundred characters each.
    const said = (name: string, count: number) =>
      Array.from({ length: count }, (_, n) => ({
        start_s: n * 5,
        end_s: n * 5 + 5,
        text: `${name}, phrase ${n}. `.padEnd(100, 'は'),
      }));
    const second = { ...TRANSCRIPT, id: '00000000-0000-4000-8000-000000000108', name: 'Suite' };
    const context = await loadTrainingContext(
      deps(
        answering(null),
        fakeStore({
          entry: {
            ...PARTICLES_ENTRY,
            id: LESSON,
            system_kind: null,
            fields: {},
            content_text: '',
          },
          transcripts: {
            [LESSON]: [
              { ...TRANSCRIPT, segments: said('Début', 90) },
              { ...second, segments: said('Suite', 12) },
            ],
          },
        }),
      ),
      request({ skill_id: null, entry_id: LESSON }),
    );
    const { passages } = context;
    expect(passages.map(({ citation }) => [citation.transcript_id, citation.start_s])).toEqual([
      ...Array.from({ length: 18 }, (_, n) => [TRANSCRIPT.id, n * 25]),
      ...[0, 25, 50].map((at) => [second.id, at]),
    ]);
    const read = passages.map((passage) => passage.text).join(' ');
    for (const { text } of [...said('Début', 90), ...said('Suite', 12)])
      expect(read).toContain(text);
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

  it('leads to the sentence of the video that answers, not to the beginning of its passage', async () => {
    const store = particlesStore({
      ...TRANSCRIPT,
      segments: [
        { start_s: 60, end_s: 64, text: 'Bonjour, on continue avec les particules.' },
        { start_s: 64, end_s: 75, text: 'は marque le thème de la phrase.' },
        { start_s: 92.4, end_s: 99, text: 'が montre qui fait l’action : 猫が寝る.' },
      ],
    });
    const context = await loadTrainingContext(deps(answering(null), store), request());
    const prompt = buildTrainingPrompt(context);
    // One passage for the AI, which cites it for two questions.
    expect(prompt.passages.get('s3')?.citation).toMatchObject({ start_s: 60 });
    const theme = exercise({
      prompt: 'Quelle particule marque le thème ?',
      answer: 'は',
      explanation: 'は marque le thème.',
      sources: ['s3', 's1'],
    });
    const kept = checkTraining(
      { title: 'T', exercises: [exercise({ sources: ['s3'] }), theme] },
      prompt,
      context,
    );
    const moment = (label: string, start_s: number) => ({
      entry_id: LESSON,
      label: `Leçon 4 : が, ${label}`,
      transcript_id: TRANSCRIPT.id,
      start_s,
    });
    expect(kept.items.map((item) => item.citations)).toEqual([
      [moment('1:32', 92.4)],
      // Notes have no moment: they stay what they are.
      [moment('1:04', 64), prompt.passages.get('s1')?.citation],
    ]);
  });

  it('leads to the answer rather than to the moment that only asks the question', async () => {
    const store = particlesStore({
      ...TRANSCRIPT,
      segments: [
        { start_s: 60, end_s: 64, text: 'Quelle particule marque le sujet ?' },
        { start_s: 92, end_s: 99, text: 'On écoute : ねこ が ねる.' },
      ],
    });
    const context = await loadTrainingContext(deps(answering(null), store), request());
    const asked = exercise({
      prompt: 'Quelle particule marque le sujet ?',
      choices: ['ねこ が ねる', 'ねこ を ねる'],
      answer: 'ねこ が ねる',
      explanation: '',
      sources: ['s3'],
    });
    const kept = checkTraining(
      { title: 'T', exercises: [asked] },
      buildTrainingPrompt(context),
      context,
    );
    expect(kept.items[0]?.citations).toEqual([
      expect.objectContaining({ label: 'Leçon 4 : が, 1:32', start_s: 92 }),
    ]);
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

  it('says beside an answer to learn only what a passage backs', async () => {
    const about = (overrides: Partial<Exercise>) =>
      exercise({ explanation: 'Rappelle-toi l’ordre de la liste.', ...overrides });
    const kept = async (
      overrides: Partial<TrainingGenerateRequest>,
      written: Exercise,
      store = particlesStore(),
    ) => {
      const context = await loadTrainingContext(deps(answering(null), store), request(overrides));
      const prompt = buildTrainingPrompt(context);
      return checkTraining({ title: 'T', exercises: [written] }, prompt, context).items[0];
    };
    const explanation = 'Rappelle-toi l’ordre de la liste.';
    for (const format of ['flashcard', 'mcq'] as const) {
      expect((await kept({ format }, about({})))?.expected.explanation).toBe(explanation);
      const unbacked = await kept({ format }, about({ sources: [] }));
      expect(unbacked?.targets).toEqual([GA]);
      expect(unbacked?.expected.explanation).toBeUndefined();
    }
    // The answer to an open question is corrected, not learnt as it is.
    expect(
      (await kept({ format: 'open' }, about({ choices: [], sources: [] })))?.expected.explanation,
    ).toBe(explanation);

    // Names alone: nothing beside the answer, even with a session cited, and always labelled.
    const names = fakeStore({
      entry: CHORDS_ENTRY,
      links: [CHORDS_SESSION],
      skillItems: { [IDS.accords]: CHORDS_ITEMS },
    });
    const card = await kept(
      { space_id: IDS.guitare, skill_id: IDS.accords, format: 'flashcard' },
      about({ prompt: 'Em7', answer: 'Mi mineur 7', targets: ['i1'], sources: ['s1'] }),
      names,
    );
    expect(card?.citations).toHaveLength(1);
    expect(card?.expected).toEqual({ answer: 'Mi mineur 7' });
    expect(card?.prompt).toEqual({ text: 'Em7', general: true });
  });

  it('takes the references out of what is read, and only them', async () => {
    const { context, prompt } = await promptFor({ format: 'flashcard' });
    const [card, bare] = checkTraining(
      {
        title: 'T',
        exercises: [
          exercise({
            prompt: 'Que marque が (i2) ?',
            answer: 'Le sujet (s1, s2)',
            explanation: 'Dit dans la leçon (s2) ; (i9) et (s2, non) restent.',
          }),
          // Only a reference: the thing to know it names.
          exercise({ prompt: 'i2', answer: 'le sujet' }),
        ],
      },
      prompt,
      context,
    ).items;
    expect(card?.prompt.text).toBe('Que marque が ?');
    expect(card?.expected).toEqual({
      answer: 'Le sujet',
      explanation: 'Dit dans la leçon ; (i9) et (s2, non) restent.',
    });
    expect(bare?.prompt.text).toBe('La particule が');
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
  it('makes one call, thought over a little, logged, and returns the training to start', async () => {
    const ai = answering({ title: 'Les particules', exercises: [exercise()] });
    const d = deps(ai);
    const training = await generateTraining(d, request(), () => 0.5);
    expect(ai.generateStructured).toHaveBeenCalledTimes(1);
    expect(ai.generateStructured.mock.calls[0]?.[0]).toMatchObject({ thinking: 'low' });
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
