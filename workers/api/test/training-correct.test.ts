import type { AiProvider, CorrectionAnswer } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import type { StoredTrainingItem, TrainingPhoto, TrainingToCorrect } from '../src/librarian/store';
import { buildCorrectionPrompt, checkCorrection, correctTraining } from '../src/training/correct';
import { fakeStore, sequentialIds } from './fixtures';

const TRAINING = '00000000-0000-4000-8000-000000000201';
const PHOTO = '00000000-0000-4000-8000-000000000202';
const LESSON = '00000000-0000-4000-8000-000000000203';

function item(position: number, overrides: Partial<StoredTrainingItem> = {}): StoredTrainingItem {
  return {
    id: `00000000-0000-4000-8000-00000000030${position}`,
    position,
    kind: 'translation',
    prompt: { text: `Traduis : phrase ${position}.` },
    expected: { answer: `réponse ${position}` },
    rubric: null,
    citations: [],
    answer: null,
    result: null,
    ...overrides,
  };
}

/** Five exercises: one right already, one typed as expected, one typed otherwise, two on paper. */
function training(overrides: Partial<TrainingToCorrect> = {}): TrainingToCorrect {
  return {
    id: TRAINING,
    title: 'Phrases avec が',
    done: false,
    items: [
      item(1, { kind: 'mcq', answer: { text: 'が', choice: 0 }, result: 'correct' }),
      item(2, { answer: { text: 'Réponse 2 !' } }),
      item(3, {
        prompt: { text: 'Traduis : le chat dort.' },
        expected: { answer: 'ねこがねる', explanation: 'が marque le sujet.' },
        rubric: 'が après ねこ.',
        citations: [{ entry_id: LESSON, label: 'Leçon 4 : が, 1:15', start_s: 75 }],
        answer: { text: 'neko wa neru' },
      }),
      item(4, {
        kind: 'handwriting',
        prompt: { text: 'Écris : sakura' },
        expected: { answer: 'さくら' },
        answer: { text: '', paper: true },
      }),
      item(5, { answer: { text: '', paper: true } }),
      item(6),
    ],
    ...overrides,
  };
}

const PHOTO_FILE: TrainingPhoto = {
  id: PHOTO,
  name: 'feuille.jpg',
  mime: 'image/jpeg',
  data: new TextEncoder().encode('jpeg').buffer,
};

function answering(data: CorrectionAnswer | null) {
  return {
    generateText: vi.fn(),
    generateStructured: vi.fn((_input: { prompt: string; system?: string; images?: unknown[] }) =>
      Promise.resolve({
        data,
        model: 'gemini-test-001',
        usage: { inputTokens: 10, outputTokens: 5 },
      }),
    ),
  } satisfies AiProvider;
}

function deps(ai: AiProvider, stored: TrainingToCorrect | null = training()) {
  const store = fakeStore({ training: stored, photos: { [PHOTO]: PHOTO_FILE } });
  return { ai, store, model: 'gemini-test', newId: sequentialIds() };
}

const AI_ANSWER: CorrectionAnswer = {
  corrections: [
    {
      exercise: 'e3',
      result: 'partial',
      feedback: 'Avec が : neko ga neru. Revois la leçon 4.',
      read: '',
      photo: 0,
    },
    { exercise: 'e4', result: 'correct', feedback: 'Bien formé.', read: 'さくら', photo: 1 },
    {
      exercise: 'e5',
      result: 'not_found',
      feedback: 'Je ne trouve pas le numéro 5.',
      read: '',
      photo: 0,
    },
    { exercise: 'e4', result: 'wrong', feedback: 'Twice', read: '', photo: 0 },
    { exercise: 'e9', result: 'correct', feedback: 'Unknown', read: '', photo: 0 },
  ],
};

describe('the correction by the AI (spec 8.10)', () => {
  it('corrects the waiting answers in one call, photos included, the expected one without asking', async () => {
    const ai = answering(AI_ANSWER);
    const d = deps(ai);
    const result = await correctTraining(d, { training_id: TRAINING, photo_ids: [PHOTO] });

    expect(ai.generateStructured).toHaveBeenCalledTimes(1);
    const input = ai.generateStructured.mock.calls[0]?.[0];
    expect(input?.images).toEqual([{ mimeType: 'image/jpeg', data: PHOTO_FILE.data }]);
    expect(input?.prompt).toContain('[e3] Traduction');
    expect(input?.prompt).toContain('Ce qui compte : が après ねこ.');
    expect(input?.prompt).toContain('Notion de sa base : « Leçon 4 : が, 1:15 »');
    expect(input?.prompt).toContain('Sa réponse : « neko wa neru »');
    expect(input?.prompt).toContain('Sa réponse : sur papier, numéro 4, à lire sur les photos.');
    // Right already, typed as expected, or not answered: not asked.
    expect(input?.prompt).not.toContain('[e1]');
    expect(input?.prompt).not.toContain('[e2]');
    expect(input?.prompt).not.toContain('[e6]');
    expect(input?.system).toContain('recopie exactement ce qu');

    expect(result.corrections).toEqual([
      { item_id: item(2).id, result: 'correct', feedback: null, read: null, file_id: null },
      {
        item_id: item(3).id,
        result: 'partial',
        feedback: 'Avec が : neko ga neru. Revois la leçon 4.',
        read: null,
        file_id: null,
      },
      {
        item_id: item(4).id,
        result: 'correct',
        feedback: 'Bien formé.',
        read: 'さくら',
        file_id: PHOTO,
      },
      {
        item_id: item(5).id,
        result: 'skipped',
        feedback: 'Je ne trouve pas le numéro 5.',
        read: null,
        file_id: null,
      },
    ]);
    expect(d.store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'training_correct', ok: true }),
    );
  });

  it('asks nothing when every answer is the one expected, and skips paper without a photo', async () => {
    const ai = answering(null);
    const stored = training({
      items: [
        item(2, { answer: { text: 'réponse 2' } }),
        item(5, { answer: { text: '', paper: true } }),
      ],
    });
    const result = await correctTraining(deps(ai, stored), {
      training_id: TRAINING,
      photo_ids: [],
    });
    expect(ai.generateStructured).not.toHaveBeenCalled();
    expect(result.corrections.map((c) => c.result)).toEqual(['correct', 'skipped']);
  });

  it('refuses a training missing or finished, and a photo that is not one of it', async () => {
    const ai = answering(AI_ANSWER);
    await expect(
      correctTraining(deps(ai, null), { training_id: TRAINING, photo_ids: [] }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      correctTraining(deps(ai, training({ done: true })), { training_id: TRAINING, photo_ids: [] }),
    ).rejects.toMatchObject({ code: 'training_done' });
    await expect(
      correctTraining(deps(ai), { training_id: TRAINING, photo_ids: [LESSON] }),
    ).rejects.toMatchObject({ code: 'bad_photo' });
    expect(ai.generateStructured).not.toHaveBeenCalled();
  });

  it('a typed answer left without its correction is a bad answer, logged', async () => {
    const d = deps(answering({ corrections: [] }));
    await expect(
      correctTraining(d, { training_id: TRAINING, photo_ids: [PHOTO] }),
    ).rejects.toMatchObject({ code: 'bad_answer' });
    expect(d.store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'training_correct', ok: false }),
    );
  });

  it('a paper answer the AI forgot counts as skipped; one photo is the photo read', () => {
    const stored = training();
    const asked = [stored.items[3] as StoredTrainingItem, stored.items[4] as StoredTrainingItem];
    const prompt = buildCorrectionPrompt(stored, asked, [PHOTO_FILE]);
    expect(prompt.prompt).toContain('Une photo de ses réponses sur papier est jointe.');
    const corrections = checkCorrection(
      {
        corrections: [
          { exercise: ' E4 ', result: 'partial', feedback: '', read: 'さくろ', photo: 7 },
        ],
      },
      prompt,
      [PHOTO_FILE],
    );
    expect(corrections).toEqual([
      { item_id: item(4).id, result: 'partial', feedback: null, read: 'さくろ', file_id: PHOTO },
      { item_id: item(5).id, result: 'skipped', feedback: null, read: null, file_id: null },
    ]);
  });
});

describe('correcting the exercises of a document (step 5 lot 4)', () => {
  it('tells whether the model answer comes from the key of the document or from the AI', () => {
    const stored = training();
    const fromKey = item(2, {
      answer: { text: 'ねこがねる' },
      expected: { answer: 'ねこがねます', answer_source: 'document' },
    });
    const fromAi = item(3, {
      answer: { text: 'neko' },
      expected: { answer: 'ねこ', answer_source: 'ai' },
    });
    const prompt = buildCorrectionPrompt(stored, [fromKey, fromAi], []);
    expect(prompt.prompt).toContain('Réponse modèle (du corrigé du document) : ねこがねます');
    expect(prompt.prompt).toContain(
      "Réponse modèle (proposée par l'IA, le document n'a pas de corrigé) : ねこ",
    );
    expect(prompt.system).toContain('elle peut se tromper');
  });
});
