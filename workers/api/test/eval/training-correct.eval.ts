import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGeminiProvider } from '../../src/ai/gemini';
import type { StoredTrainingItem, TrainingPhoto } from '../../src/librarian/store';
import { correctTraining } from '../../src/training/correct';
import { fakeStore } from '../fixtures';
import { apiKey, model, noGemini, real } from './real';

// Regression test of the Correcteur's prompt (step 5 lot 3, spec 8.10), asked of the real Gemini:
// two translations typed (one right but written otherwise, one with the wrong particle) and two
// words in hiragana written on a sheet (one right, one wrong), read on its photo. Run by
// `npm run eval:training`; skipped without GEMINI_API_KEY and GEMINI_MODEL. One call.

const TRAINING = '00000000-0000-4000-8000-000000000201';
const PHOTO = '00000000-0000-4000-8000-000000000202';
const LESSON = '00000000-0000-4000-8000-000000000203';

function item(
  position: number,
  kind: string,
  text: string,
  answer: string,
  given: Record<string, unknown>,
): StoredTrainingItem {
  return {
    id: `00000000-0000-4000-8000-00000000030${position}`,
    position,
    kind,
    prompt: { text },
    expected: { answer },
    rubric: kind === 'translation' ? 'La bonne particule ; kana ou kanji acceptés.' : null,
    citations: [{ entry_id: LESSON, label: 'Leçon 4 : は et が' }],
    answer: given,
    result: null,
  };
}

describe.skipIf(noGemini)('Correcteur, real Gemini', () => {
  const ai = createGeminiProvider({ apiKey, model });

  it('corrects typed translations and reads a sheet of kana on its photo', async ({ skip }) => {
    // A sheet with « 3. さくら » and « 4. ねて » written on it (test/fixtures/feuille-kana.jpg).
    const bytes = readFileSync(new URL('../fixtures/feuille-kana.jpg', import.meta.url));
    const photo: TrainingPhoto = {
      id: PHOTO,
      name: 'feuille-kana.jpg',
      mime: 'image/jpeg',
      data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    };
    const store = fakeStore({
      training: {
        id: TRAINING,
        title: 'Japonais : phrases et hiragana',
        done: false,
        items: [
          item(1, 'translation', 'Traduis : le chat dort.', 'ねこがねる', { text: '猫が寝る' }),
          item(2, 'translation', 'Traduis : moi, je suis étudiant.', 'わたしはがくせいです', {
            text: 'わたしをがくせいです',
          }),
          item(3, 'handwriting', 'Écris en hiragana : sakura', 'さくら', { text: '', paper: true }),
          item(4, 'handwriting', 'Écris en hiragana : neko', 'ねこ', { text: '', paper: true }),
        ],
      },
      photos: { [PHOTO]: photo },
    });

    const { corrections } = await real(
      () =>
        correctTraining(
          { ai, store, model, newId: () => crypto.randomUUID() },
          { training_id: TRAINING, photo_ids: [PHOTO] },
        ),
      skip,
      'du Correcteur',
    );
    console.log(JSON.stringify(corrections, null, 2));

    const [cat, student, sakura, neko] = corrections;
    expect(corrections).toHaveLength(4);
    // Right, in kanji rather than in kana.
    expect(cat?.result).toBe('correct');
    // The wrong particle: not right, and the feedback says what to write.
    expect(student?.result).not.toBe('correct');
    expect(student?.feedback ?? '').toMatch(/は|wa/);
    // Read on the photo, on the photo given.
    expect(sakura).toMatchObject({ result: 'correct', file_id: PHOTO });
    expect(sakura?.read ?? '').toContain('さくら');
    expect(neko?.result).not.toBe('correct');
    expect(neko?.read ?? '').toContain('ねて');
  });
});
