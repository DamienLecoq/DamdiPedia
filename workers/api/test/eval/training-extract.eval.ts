import type { StoredEntry } from '../../src/librarian/store';
import { describe, expect, it } from 'vitest';
import { createGeminiProvider } from '../../src/ai/gemini';
import { generateTraining } from '../../src/training/generate';
import { CHORDS_ENTRY, fakeStore, IDS, NOW } from '../fixtures';
import { apiKey, model, noGemini, real } from './real';

// Regression test of the exercises taken from a document (step 5 lot 4), asked of the real
// Gemini: a sheet of Japanese exercises (three multiple choice questions, two sentences to
// translate, one question without key, a listening exercise that cannot be done here) with its
// key on page 2. Run by `npm run eval:training`; skipped without GEMINI_API_KEY and GEMINI_MODEL.
// One call.

const SHEET = '00000000-0000-4000-8000-000000000201';
const PDF = '00000000-0000-4000-8000-000000000202';

const SHEET_ENTRY: StoredEntry = {
  ...CHORDS_ENTRY,
  id: SHEET,
  title: 'Fiche 3 : は et が',
  type_name: 'Ressource',
  system_kind: null,
  fields: {},
  content_text: '',
  space_ids: [IDS.japonais],
};

const PAGE_1 = `Fiche 3 — Les particules は et が

Exercice 1. Choisis la bonne particule.
a) ねこ（  ）ねています。   は ／ が ／ を
b) わたし（  ）がくせいです。   は ／ を ／ に
c) だれ（  ）きましたか。   は ／ が ／ で

Exercice 2. Traduis en japonais.
a) Le chien mange.
b) Moi, je suis professeur.

Exercice 3. Écoute l'enregistrement et note les particules entendues.

Exercice 4. Explique en une phrase pourquoi on dit « だれがきましたか » et non « だれはきましたか ».`;

const PAGE_2 = `Corrigé
Exercice 1 : a) が  b) は  c) が
Exercice 2 : a) いぬがたべます。  b) わたしはせんせいです。`;

describe.skipIf(noGemini)('exercises taken from a document, real Gemini', () => {
  const ai = createGeminiProvider({ apiKey, model });

  it('copies the exercises one by one, with the answers of the key, and leaves out the listening', async ({
    skip,
  }) => {
    const store = fakeStore({
      entry: SHEET_ENTRY,
      pages: {
        [SHEET]: [
          { file_id: PDF, file_name: 'fiche-3.pdf', kind: 'pdf', page: 1, text: PAGE_1 },
          { file_id: PDF, file_name: 'fiche-3.pdf', kind: 'pdf', page: 2, text: PAGE_2 },
        ],
      },
    });
    const training = await real(
      () =>
        generateTraining(
          { ai, store, model, newId: () => crypto.randomUUID() },
          {
            space_id: IDS.japonais,
            skill_id: null,
            entry_id: SHEET,
            item_id: null,
            format: 'open',
            count: 20,
            difficulty: 'medium',
            request: null,
            file_id: PDF,
            page_from: 1,
            page_to: 1,
            now: NOW,
          },
        ),
      skip,
      'des exercices d’un document',
    );
    console.log(JSON.stringify(training, null, 2));
    const { items } = training;

    // Each question apart: 3 choices, 2 translations, the explanation; not the listening.
    expect(items.length).toBeGreaterThanOrEqual(5);
    expect(items.length).toBeLessThanOrEqual(7);
    expect(items.some((item) => /écoute|enregistrement/i.test(item.prompt.text))).toBe(false);
    expect(items.every((item) => typeof item.prompt.label === 'string')).toBe(true);
    expect(items.every((item) => item.citations?.[0]?.page === 1)).toBe(true);

    // The multiple choice questions, with the answer of the key (read on page 2).
    const choices = items.filter((item) => item.kind === 'mcq');
    expect(choices.length).toBe(3);
    const right = choices.map((item) => item.prompt.choices?.[item.expected.choice ?? -1]);
    expect(right).toEqual(['が', 'は', 'が']);
    expect(choices.every((item) => item.expected.answer_source === 'document')).toBe(true);

    // The translations, with the answers of the key.
    const translations = items.filter((item) => item.kind === 'translation');
    expect(translations.length).toBe(2);
    expect(translations.every((item) => item.expected.answer_source === 'document')).toBe(true);
    expect(translations.map((item) => item.expected.answer).join(' ')).toContain('いぬ');

    // The question the key does not answer: the answer is the AI's, and says so.
    const why = items.find(
      (item) => /だれ.*きましたか/.test(item.prompt.text) && item.kind !== 'mcq',
    );
    expect(why?.expected.answer_source).toBe('ai');
  });
});
