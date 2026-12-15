import { normalizeWords, type SetupProposalRequest } from '@damdipedia/shared';
import { describe, expect, it, type TestContext } from 'vitest';
import { AiQuotaError, isTransientAiError } from '../../src/ai/errors';
import { createGeminiProvider } from '../../src/ai/gemini';
import { askSetupQuestions, proposeSetup, type SetupDeps } from '../../src/setup/run';
import { fakeStore } from '../fixtures';

// Regression test of the guided space creation's prompts (spec 6.2): a games space, answered as
// the reference type Jeu of the spec would be (annex A4), with its views and a series each game
// links to (step 2, lot 5), told to the real Gemini. Run by
// `npm run eval:setup` with GEMINI_API_KEY and GEMINI_MODEL set; skipped without them. Each run
// is two calls on the free quota.
const apiKey = import.meta.env.GEMINI_API_KEY ?? '';
const model = import.meta.env.GEMINI_MODEL ?? '';

const BASICS = {
  name: 'Jeux vidéo',
  description: 'Les jeux auxquels je joue, sur Switch 2 et sur PC.',
};

const ANSWERS: SetupProposalRequest['answers'] = [
  {
    question: 'Que veux-tu suivre dans cet espace ?',
    answer: 'Les jeux : ceux que je veux faire, ceux en cours et ceux que j’ai finis.',
  },
  {
    question: 'Par quelles étapes passe un jeu ?',
    answer: 'Backlog, en cours, fini ou abandonné.',
  },
  { question: 'Comment notes-tu un jeu ?', answer: 'Une note sur 20, et un avis écrit.' },
  {
    question: 'Que veux-tu garder quand tu finis un jeu ?',
    answer: 'La date de fin, et si je l’ai fait à 100 %.',
  },
  { question: 'Sur quoi joues-tu ?', answer: 'Switch 2 ou PC.' },
  {
    question: 'Comment veux-tu voir tes jeux ?',
    answer:
      'En galerie avec leur jaquette, et une fiche par série (Zelda, Mario…) avec ses jeux reliés.',
  },
];

function setupDeps(): SetupDeps {
  return { ai: createGeminiProvider({ apiKey, model }), store: fakeStore(), model };
}

/** Runs one real call; a used-up quota or a busy Gemini says nothing of the prompts. */
async function real<T>(call: () => Promise<T>, skip: TestContext['skip']): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof AiQuotaError) {
      console.warn('::notice::Quota Gemini atteint : évaluation de la création guidée sautée.');
      skip();
    }
    if (isTransientAiError(error)) {
      console.warn('::notice::Gemini surchargé : évaluation de la création guidée sautée.');
      skip();
    }
    throw error;
  }
}

describe.skipIf(apiKey === '' || model === '')('Guided space creation, real Gemini', () => {
  it('asks a few short questions about the space', async ({ skip }) => {
    const { questions } = await real(() => askSetupQuestions(setupDeps(), BASICS), skip);
    console.log(JSON.stringify(questions, null, 2));

    expect(questions.length).toBeGreaterThanOrEqual(3);
    expect(questions.length).toBeLessThanOrEqual(6);
    for (const question of questions) {
      expect(question.text).toMatch(/\?$/);
      // Out of scope (spec 6.2): no reminders, planning or goals.
      expect(normalizeWords(question.text)).not.toMatch(/rappel|notif|objectif|planning/);
    }
  });

  it('proposes a type close to the reference type Jeu', async ({ skip }) => {
    const proposal = await real(
      () => proposeSetup(setupDeps(), { ...BASICS, answers: ANSWERS }),
      skip,
    );
    console.log(JSON.stringify(proposal, null, 2));

    // The user's Morceau (Guitare) and Leçon (Japonais) have nothing to do with games.
    expect(proposal.reuse).toEqual([]);
    expect(proposal.types.length).toBeGreaterThanOrEqual(1);
    expect(proposal.types.length).toBeLessThanOrEqual(3);

    const game = proposal.types.find((type) => normalizeWords(type.name).includes('jeu'));
    expect(game).toBeDefined();
    if (!game) return;
    expect(game.icon).not.toBeNull();

    const kinds = game.fields.map((field) => field.kind);
    expect(kinds).toEqual(expect.arrayContaining(['status', 'rating20', 'date', 'checkbox']));
    const status = game.fields.find((field) => field.kind === 'status');
    expect(status?.options?.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(status?.options?.map((option) => normalizeWords(option.label))).toEqual(
      expect.arrayContaining([expect.stringMatching(/fini/), expect.stringMatching(/abandon/)]),
    );

    // A series of its own, that each game links to.
    const series = proposal.types.find((type) => normalizeWords(type.name).includes('serie'));
    expect(series).toBeDefined();
    const link = game.fields.find((field) => field.kind === 'entry_ref');
    expect(link?.ref_type_id).toBe(series?.id);

    // Views of the space: a gallery of the games among them.
    expect(proposal.views.length).toBeGreaterThanOrEqual(1);
    expect(proposal.views.length).toBeLessThanOrEqual(6);
    expect(proposal.views).toEqual(
      expect.arrayContaining([expect.objectContaining({ layout: 'gallery', type_id: game.id })]),
    );
  });
});
