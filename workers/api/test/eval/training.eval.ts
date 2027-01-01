import type { TrainingGenerateRequest } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { createGeminiProvider } from '../../src/ai/gemini';
import { generateTraining } from '../../src/training/generate';
import { CHORDS_ENTRY, CHORDS_ITEMS, CHORDS_SESSION, fakeStore, IDS, NOW } from '../fixtures';
import { apiKey, model, noGemini, real } from './real';

// Regression test of the Prof's prompt (step 5 lots 2 and 3, spec 6.6 and annex A7), asked of the
// real Gemini: multiple choice questions in mode base on what a lesson says, each resting on the
// base; sentences to translate with only what the lesson teaches; a guitar challenge in mode
// base_general on Em7 → G; flashcards on characters the base only names, all of them right. Run by
// `npm run eval:training`; skipped without GEMINI_API_KEY and GEMINI_MODEL. Four calls on the free
// quota.

const PARTICLES = '00000000-0000-4000-8000-000000000101';
const WA = '00000000-0000-4000-8000-000000000102';
const GA = '00000000-0000-4000-8000-000000000103';
const LESSON = '00000000-0000-4000-8000-000000000104';
const HIRAGANA = '00000000-0000-4000-8000-000000000105';

/** The characters of the false flashcard of 2026-12-31, and how each is read. */
const READINGS: Record<string, string[]> = {
  あ: ['a'],
  い: ['i'],
  う: ['u', 'ou'],
  え: ['e', 'é'],
  お: ['o'],
  か: ['ka'],
  き: ['ki'],
  く: ['ku', 'kou'],
  け: ['ke', 'ké'],
  こ: ['ko'],
  し: ['shi', 'chi', 'si'],
};
const KANA = Object.keys(READINGS);
const SOUNDS = Object.values(READINGS).flat();

/** The reading a side gives: its last word (« le hiragana o »), or the only one there (« ki en hiragana »). */
function readingIn(side: string): string | undefined {
  const words =
    side
      .toLowerCase()
      .replace(/\bse (lit|dit|prononce|note|écrit)/g, '')
      .match(/\p{L}+/gu) ?? [];
  const sounds = words.filter((word) => SOUNDS.includes(word));
  const last = words.at(-1) ?? '';
  return SOUNDS.includes(last) ? last : sounds.length === 1 ? sounds[0] : undefined;
}

function request(overrides: Partial<TrainingGenerateRequest>): TrainingGenerateRequest {
  return {
    space_id: IDS.japonais,
    skill_id: PARTICLES,
    entry_id: null,
    item_id: null,
    format: 'mcq',
    count: 4,
    difficulty: 'easy',
    request: null,
    now: NOW,
    ...overrides,
  };
}

/** The skill « Particules », its things to know, and the lesson that teaches them, transcribed. */
function particlesStore() {
  return fakeStore({
    entry: {
      ...CHORDS_ENTRY,
      id: PARTICLES,
      title: 'Particules',
      fields: { level: 1 },
      space_ids: [IDS.japonais],
    },
    skillItems: {
      [PARTICLES]: [
        { id: WA, label: 'La particule は (thème)', done: false },
        { id: GA, label: 'La particule が (sujet)', done: false },
      ],
    },
    resources: [WA, GA].map((item) => ({
      item_id: item,
      entry_id: LESSON,
      entry_title: 'Leçon 4 : は et が',
      entry_text: '',
      file_id: null,
      file_name: null,
      page: null,
    })),
    transcripts: {
      [LESSON]: [
        {
          id: '00000000-0000-4000-8000-000000000107',
          entry_id: LESSON,
          name: 'Leçon 4',
          duration_s: 300,
          status: 'done',
          done_s: 300,
          language: 'fr',
          segments: [
            {
              start_s: 12,
              end_s: 40,
              text: 'Aujourd’hui, deux particules. は (qui se prononce « wa ») marque le thème de la phrase : わたしは がくせいです, moi, je suis étudiant.',
            },
            {
              start_s: 41,
              end_s: 80,
              text: 'が marque le sujet, celui qui fait l’action, souvent une information nouvelle : ねこが います, il y a un chat.',
            },
            {
              start_s: 81,
              end_s: 120,
              text: 'Pour une question avec un mot interrogatif comme だれ, on utilise が : だれが きましたか, qui est venu ?',
            },
          ],
        },
      ],
    },
  });
}

describe.skipIf(noGemini)('Prof, a training written by the AI, real Gemini', () => {
  const ai = createGeminiProvider({ apiKey, model });

  it('writes questions on what the lesson says, each resting on the base (mode base)', async ({
    skip,
  }) => {
    const store = particlesStore();
    const training = await real(
      () =>
        generateTraining(
          { ai, store, model, newId: () => crypto.randomUUID() },
          request({ format: 'mcq' }),
        ),
      skip,
      'du Prof (QCM)',
    );
    console.log(JSON.stringify(training, null, 2));

    expect(training.knowledge).toBe('base');
    expect(training.items.length).toBeGreaterThanOrEqual(2);
    for (const item of training.items) {
      expect(item.kind).toBe('mcq');
      expect(item.prompt.general).toBeUndefined();
      const choices = item.prompt.choices ?? [];
      expect(choices.length).toBeGreaterThanOrEqual(2);
      expect(item.expected.choice).toBeLessThan(choices.length);
      // Each question rests on the lesson or on a thing to know of the base.
      expect((item.citations ?? []).length + item.targets.length).toBeGreaterThan(0);
      expect(`${item.prompt.text} ${choices.join(' ')}`).toMatch(/[はが]|wa|ga/i);
    }
    // At least one cites the lesson, at its moment.
    expect(
      training.items.some((item) =>
        item.citations?.some((citation) => citation.entry_id === LESSON),
      ),
    ).toBe(true);
  });

  it('writes sentences to translate with what the lesson teaches only, citing it (mode base, annex A7)', async ({
    skip,
  }) => {
    const training = await real(
      () =>
        generateTraining(
          { ai, store: particlesStore(), model, newId: () => crypto.randomUUID() },
          request({ format: 'translation', count: 4 }),
        ),
      skip,
      'du Prof (traduction)',
    );
    console.log(JSON.stringify(training, null, 2));

    expect(training.knowledge).toBe('base');
    expect(training.items.length).toBeGreaterThanOrEqual(2);
    for (const item of training.items) {
      expect(item.kind).toBe('translation');
      expect(item.prompt.text).toMatch(/^Tradui/i);
      expect(item.prompt.text).not.toMatch(/^Tradui[a-z]*\s*:?\s*(quel|comment|pourquoi)/i);
      expect(item.prompt.general).toBeUndefined();
      // The answer expected, in Japanese, with one of the particles of the lesson.
      expect(item.expected.answer ?? '').toMatch(/[はが]/);
      expect((item.citations ?? []).length + item.targets.length).toBeGreaterThan(0);
    }
    expect(training.items.some((item) => (item.rubric ?? '').trim() !== '')).toBe(true);
    expect(
      training.items.some((item) =>
        item.citations?.some((citation) => citation.entry_id === LESSON),
      ),
    ).toBe(true);
  });

  it('writes a practical challenge on what blocks, from general knowledge, labelled (mode base_general)', async ({
    skip,
  }) => {
    const store = fakeStore({
      entry: CHORDS_ENTRY,
      links: [CHORDS_SESSION],
      skillItems: { [IDS.accords]: CHORDS_ITEMS },
    });
    const training = await real(
      () =>
        generateTraining(
          { ai, store, model, newId: () => crypto.randomUUID() },
          request({
            space_id: IDS.guitare,
            skill_id: IDS.accords,
            item_id: IDS.em7,
            format: 'practical',
            count: 1,
          }),
        ),
      skip,
      'du Prof (défi)',
    );
    console.log(JSON.stringify(training, null, 2));

    expect(training.knowledge).toBe('base_general');
    expect(training.items).toHaveLength(1);
    const [challenge] = training.items;
    expect(challenge?.kind).toBe('practical');
    expect(challenge?.prompt.text).toMatch(/Em7|G/);
    // Something to measure: a tempo, a number of times, a length of time.
    expect(challenge?.prompt.text).toMatch(/\d/);
    expect(challenge?.expected.answer?.trim()).not.toBe('');
    expect(challenge?.targets).toContain(IDS.em7);
  });

  it('writes cards that are right on characters the base only names, labelled (mode base_general)', async ({
    skip,
  }) => {
    // お and し missed, every character already asked, the hardest level: where the AI ran out of
    // simple questions and asked which character comes just before し, with a wrong answer.
    const missed = (label: string) => label === 'お' || label === 'し';
    const store = fakeStore({
      entry: {
        ...CHORDS_ENTRY,
        id: HIRAGANA,
        title: 'Hiragana',
        fields: { level: 1 },
        content_text: '',
        space_ids: [IDS.japonais],
      },
      skillItems: {
        [HIRAGANA]: KANA.map((label, n) => ({
          id: `00000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`,
          label,
          done: !missed(label),
        })),
      },
      past: {
        [HIRAGANA]: KANA.map((prompt) => ({
          kind: 'recognition',
          prompt,
          result: missed(prompt) ? 'wrong' : 'correct',
        })),
      },
    });
    const training = await real(
      () =>
        generateTraining(
          { ai, store, model, newId: () => crypto.randomUUID() },
          request({ skill_id: HIRAGANA, format: 'flashcard', count: 10, difficulty: 'hard' }),
        ),
      skip,
      'du Prof (cartes)',
    );
    console.log(JSON.stringify(training, null, 2));

    expect(training.knowledge).toBe('base_general');
    let checked = 0;
    for (const item of training.items) {
      const { text } = item.prompt;
      const answer = item.expected.answer ?? '';
      expect(item.prompt.general).toBe(true);
      expect(item.expected.explanation).toBeUndefined();
      // Neither its place in the list, nor what it looks like.
      expect(`${text} ${answer}`).not.toMatch(
        /\b(juste avant|juste après|vient avant|vient après|précède|suit|liste|ressembl|combien)/i,
      );
      // One character alone on a side, one reading on the other: they go together. Anything else is
      // left out.
      const kana = `${text}${answer}`.match(/[\p{Script=Hiragana}\p{Script=Han}]/gu) ?? [];
      const reading = readingIn(text.includes(kana[0] ?? '?') ? answer : text);
      const right = READINGS[kana[0] ?? ''];
      if (kana.length !== 1 || !right || !reading) continue;
      expect(right).toContain(reading);
      checked += 1;
    }
    expect(checked).toBeGreaterThanOrEqual(3);
  });
});
