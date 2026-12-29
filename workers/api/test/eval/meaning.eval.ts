import { EMBEDDING_DIMENSIONS, meaningDocument, meaningQuery } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { createGeminiProvider } from '../../src/ai/gemini';
import { MIN_SIMILARITY } from '../../src/search/meaning';
import { apiKey, model, noGemini, real } from './real';

// The search by meaning on the real model (step 11): each question, asked with other words than
// those of its entry, finds that entry first and close enough; a question about nothing of the
// base finds nothing close enough. The similarities are printed, to set MIN_SIMILARITY. Run by
// `npm run eval:meaning`; skipped without GEMINI_API_KEY and GEMINI_MODEL. Two calls on the free
// quota: the entries in one batch, the questions in another.

const ENTRIES = [
  {
    title: 'Spring Arm',
    body: 'Notion\nmoteur : Unreal 5\nComposant qui garde la vue à distance derrière le pawn, avec une longueur de bras et un lag pour adoucir les mouvements.',
  },
  {
    title: 'Points de vie',
    body: 'Notion\nVariable Health, fonction ApplyDamage, le pawn meurt à 0 et réapparaît au checkpoint.',
  },
  {
    title: 'Exercices de vélocité',
    body: 'Exercice\ninstrument : guitare\nGammes au métronome en alternate picking, monter de 5 bpm chaque semaine.',
  },
  {
    title: 'Wonderwall',
    body: 'Morceau\nstatut : en cours\nIntro en mi mineur avec capo 2, rythmique en doubles croches.',
  },
  {
    title: 'Katakana',
    body: 'Compétence\nLes 46 signes de base\nLes sons longs\nSyllabaire des mots venus d’autres langues : コーヒー se lit kōhī.',
  },
  {
    title: 'Particule は',
    body: 'Notion\nMarque le thème de la phrase, se prononce « wa ».',
  },
  {
    title: 'Jeu de tanks',
    body: 'Projet\ngithub : https://github.com/DamienLecoq/tank-game\nPetit jeu de chars en vue de dessus fait sous Unreal pendant le semestre.',
  },
  {
    title: '',
    body: 'Séance\ndate : 2026-12-20\nTravaillé le saut et le double saut du personnage, réglé la gravité.',
  },
];

const QUESTIONS = [
  { question: 'comment placer la vue à la troisième personne', expected: 'Spring Arm' },
  { question: 'quand mon perso prend des dégâts', expected: 'Points de vie' },
  { question: 'jouer plus vite à la guitare', expected: 'Exercices de vélocité' },
  { question: 'écrire les mots anglais en japonais', expected: 'Katakana' },
  { question: 'mon projet de char d’assaut', expected: 'Jeu de tanks' },
  { question: 'quand ai-je travaillé les sauts', expected: '' },
];

const UNRELATED = 'recette de la pâte à crêpes';

function dot(a: readonly number[], b: readonly number[]): number {
  return a.reduce((sum, value, index) => sum + value * (b[index] ?? 0), 0);
}

describe.skipIf(noGemini)('Search by meaning, real Gemini', () => {
  it('finds each entry asked with other words, and nothing for a question off the base', async ({
    skip,
  }) => {
    const ai = createGeminiProvider({ apiKey, model });
    const documents = await real(
      () =>
        ai.embed({
          texts: ENTRIES.map((entry) => meaningDocument(entry.title, entry.body)),
          dimensions: EMBEDDING_DIMENSIONS,
        }),
      skip,
      'de la recherche par le sens',
    );
    const questions = await real(
      () =>
        ai.embed({
          texts: [...QUESTIONS.map((one) => one.question), UNRELATED].map(meaningQuery),
          dimensions: EMBEDDING_DIMENSIONS,
        }),
      skip,
      'de la recherche par le sens',
    );

    const ranked = questions.vectors.map((vector) =>
      ENTRIES.map((entry, index) => ({
        title: entry.title,
        similarity: dot(vector, documents.vectors[index] ?? []),
      })).sort((a, b) => b.similarity - a.similarity),
    );
    // Printed for the CI log: what MIN_SIMILARITY is set from.
    [...QUESTIONS.map((one) => one.question), UNRELATED].forEach((question, index) => {
      const top = (ranked[index] ?? [])
        .slice(0, 3)
        .map((hit) => `${hit.title || '(séance)'} ${hit.similarity.toFixed(3)}`);
      console.log(`« ${question} » → ${top.join(' | ')}`);
    });

    QUESTIONS.forEach(({ question, expected }, index) => {
      const [best] = ranked[index] ?? [];
      expect(best?.title, question).toBe(expected);
      expect(best?.similarity ?? 0, question).toBeGreaterThanOrEqual(MIN_SIMILARITY);
    });
    const [offBase] = ranked[QUESTIONS.length] ?? [];
    expect(offBase?.similarity ?? 1, UNRELATED).toBeLessThan(MIN_SIMILARITY);
  });
});
