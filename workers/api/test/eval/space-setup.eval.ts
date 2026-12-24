import { normalizeWords, type SetupProposalRequest } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { createGeminiProvider } from '../../src/ai/gemini';
import {
  askSetupQuestions,
  proposeSetup,
  proposeTypeContents,
  type SetupDeps,
} from '../../src/setup/run';
import { fakeStore } from '../fixtures';
import { apiKey, model, noGemini, real } from './real';

// Regression test of the guided space creation's prompts (spec 6.2): a games space, answered as
// the reference type Jeu of the spec would be (annex A4), with its views and a series each game
// links to (step 2, lot 5), told to the real Gemini. Run by
// `npm run eval:setup` with GEMINI_API_KEY and GEMINI_MODEL set; skipped without them. Each run
// is two calls on the free quota.

const WHAT = 'de la création guidée';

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

/** A space to learn Japanese, answered as the reference tree A2 would be (spec, annex A2). */
const JAPANESE = {
  name: 'Japonais',
  description: 'Apprendre le japonais avec la chaîne YouTube « Cours de japonais ! ».',
};

const JAPANESE_ANSWERS: SetupProposalRequest['answers'] = [
  {
    question: 'Que veux-tu suivre dans cet espace ?',
    answer: 'Les leçons vidéo de la playlist, et ce que j’apprends.',
  },
  {
    question: 'Que veux-tu apprendre ?',
    answer:
      'Les kana d’abord : les hiragana, puis les katakana (avec les règles de katakanisation et les noms propres étrangers), les allongements et les combinaisons. Ensuite les kanji et leurs deux lectures.',
  },
  {
    question: 'Qu’as-tu déjà vu ?',
    answer: 'Les bases : le romaji, les chiffres arabiasuji, les accents et la pause.',
  },
];

/** Two domains far from each other: the template of each type is set for its domain (annex A8). */
const COOKING = { name: 'Cuisine', description: 'Mes recettes, testées et à tester.' };
const COOKING_ANSWERS: SetupProposalRequest['answers'] = [
  { question: 'Que veux-tu suivre dans cet espace ?', answer: 'Mes recettes.' },
  {
    question: 'Que veux-tu garder pour chaque recette ?',
    answer: 'Les ingrédients avec leurs quantités, les étapes et le temps de chacune.',
  },
];

const DRUMS = { name: 'Batterie', description: 'J’apprends la batterie.' };
const DRUMS_ANSWERS: SetupProposalRequest['answers'] = [
  {
    question: 'Que veux-tu suivre dans cet espace ?',
    answer: 'Les morceaux que j’apprends à jouer.',
  },
  {
    question: 'Que veux-tu noter pour chaque morceau ?',
    answer: 'Sa structure, partie par partie, avec le rythme de chaque partie et mes remarques.',
  },
];

const UKULELE = { name: 'Ukulélé', description: 'J’apprends le ukulélé.' };
const UKULELE_ANSWERS: SetupProposalRequest['answers'] = [
  {
    question: 'Que veux-tu suivre dans cet espace ?',
    answer: 'Les morceaux que j’apprends à jouer.',
  },
  {
    question: 'Que veux-tu noter pour chaque morceau ?',
    answer: 'Les accords à connaître, avec leurs positions sur le manche, et mes remarques.',
  },
];

function setupDeps(): SetupDeps {
  return { ai: createGeminiProvider({ apiKey, model }), store: fakeStore(), model };
}

describe.skipIf(noGemini)('Guided space creation, real Gemini', () => {
  it('asks a few short questions about the space', async ({ skip }) => {
    const { questions } = await real(() => askSetupQuestions(setupDeps(), BASICS), skip, WHAT);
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
      WHAT,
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

    // Public values (an average length, a price, the press's mark) for Claude to look up; what
    // the user notes (the status) is not one.
    expect(game.fields.some((field) => field.web_fillable)).toBe(true);
    expect(status?.web_fillable).toBeUndefined();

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

    // Games are played, not learned: no skills, no training.
    expect(proposal.skills).toEqual([]);
    expect(proposal.training_formats).toEqual([]);
    // Its dashboard counts or lists the games; no skills widget without skills.
    const widgets = proposal.widgets ?? [];
    expect(widgets.some((widget) => widget.source === game.id)).toBe(true);
    expect(widgets.map((widget) => widget.kind)).not.toContain('skills');
  });

  it('proposes the skills of the reference tree A2', async ({ skip }) => {
    const proposal = await real(
      () => proposeSetup(setupDeps(), { ...JAPANESE, answers: JAPANESE_ANSWERS }),
      skip,
      WHAT,
    );
    console.log(JSON.stringify(proposal.skills, null, 2));
    console.log(JSON.stringify(proposal.training_formats, null, 2));
    // A language: reading the kana, and more than one way to train.
    const formats = (proposal.training_formats ?? []).map((one) => one.format);
    expect(formats).toContain('recognition');
    expect(formats.length).toBeGreaterThanOrEqual(2);
    // A language learned: its dashboard shows the skills being worked on.
    expect((proposal.widgets ?? []).map((widget) => widget.kind)).toContain('skills');
    // Some action of its own (step 7, lot 3), not one the app gives already.
    console.log(JSON.stringify(proposal.actions, null, 2));
    const actions = proposal.actions ?? [];
    expect(actions.length).toBeGreaterThanOrEqual(1);
    expect(actions.map((action) => normalizeWords(action.name))).not.toContain('resumer');

    const named = (word: string) =>
      proposal.skills.find((skill) => normalizeWords(skill.title).includes(word));
    const hiragana = named('hiragana');
    const katakana = named('katakana');
    // Both under one skill (« Kana » in A2; Gemini sometimes names it « Bases », « Écriture »…).
    const parent = proposal.skills.find((skill) => skill.id === hiragana?.part_of);
    expect(parent).toBeDefined();
    expect(katakana?.part_of).toBe(parent?.id);
    expect(named('kanji')).toBeDefined();
    expect(katakana?.items.map(normalizeWords)).toEqual(
      expect.arrayContaining([expect.stringMatching(/katakanisation/)]),
    );
    // Things to know are short: a few words each.
    for (const skill of proposal.skills) {
      for (const item of skill.items) expect(item.length).toBeLessThanOrEqual(80);
    }
    // No type for skills: the app has them already.
    expect(proposal.types.map((type) => normalizeWords(type.name))).not.toContain('competence');
  });

  it('sets the template of a recipe: ingredients in a table, steps with durations', async ({
    skip,
  }) => {
    const proposal = await real(
      () => proposeSetup(setupDeps(), { ...COOKING, answers: COOKING_ANSWERS }),
      skip,
      WHAT,
    );
    console.log(JSON.stringify(proposal.types, null, 2));
    const blocks = proposal.types.flatMap((type) => type.blocks);
    const table = blocks.find((block) => block.kind === 'table');
    expect(table?.kind === 'table' && table.config.columns.length).toBeGreaterThanOrEqual(2);
    expect(
      table?.kind === 'table' && table.config.columns.some((column) => column.kind === 'number'),
    ).toBe(true);
    const steps = blocks.find((block) => block.kind === 'steps');
    expect(steps?.kind === 'steps' && steps.config.durations).toBe(true);
  });

  it('sets the template of a drum song: its sections with a rhythm line, a grid with sounds', async ({
    skip,
  }) => {
    const proposal = await real(
      () => proposeSetup(setupDeps(), { ...DRUMS, answers: DRUMS_ANSWERS }),
      skip,
      WHAT,
    );
    console.log(JSON.stringify(proposal.types, null, 2));
    const sections = proposal.types
      .flatMap((type) => type.blocks)
      .find((block) => block.kind === 'sections');
    expect(sections).toBeDefined();
    if (sections?.kind !== 'sections') return;
    expect(normalizeWords(sections.config.line_label ?? '')).toMatch(/rythm/);
    expect(sections.data.sections.length).toBeGreaterThanOrEqual(2);
    // A rhythm to check cell by cell and listen to (step 6, lot 4).
    const grid = proposal.types
      .flatMap((type) => type.blocks)
      .find((block) => block.kind === 'grid');
    expect(
      grid?.kind === 'grid' && grid.config.rows.filter((row) => row.sound !== null).length,
    ).toBeGreaterThanOrEqual(2);
    expect(grid?.kind === 'grid' && grid.config.count).toBe('beats');
    // Its automations (step 7, lot 4), if any: a rule run while practising never overwrites a
    // value chosen, it starts from given ones.
    console.log(JSON.stringify(proposal.automations, null, 2));
    for (const rule of proposal.automations ?? []) {
      if (rule.trigger === 'worked_on') expect(rule.only_from).not.toBeNull();
    }
  });

  it('sets the template of a ukulele song: its chords drawn for the ukulele', async ({ skip }) => {
    const proposal = await real(
      () => proposeSetup(setupDeps(), { ...UKULELE, answers: UKULELE_ANSWERS }),
      skip,
      WHAT,
    );
    console.log(JSON.stringify(proposal.types, null, 2));
    // A notation of chords, shown as diagrams for the space's instrument (step 6, lot 5).
    const chords = proposal.types
      .flatMap((type) => type.blocks)
      .find((block) => block.kind === 'notation' && block.config.format === 'chords');
    expect(chords?.kind === 'notation' && chords.config.instrument).toBe('ukulele');
  });

  it('completes a bare recipe type: blocks it lacks, no field it has', async ({ skip }) => {
    const cuisine = '00000000-0000-4000-8000-0000000000a9';
    const recette = '00000000-0000-4000-8000-0000000000b9';
    const store = fakeStore({
      spaces: [{ id: cuisine, name: COOKING.name, description: COOKING.description }],
      types: [
        {
          id: recette,
          name: 'Recette',
          fields: [{ key: 'note', label: 'Note', kind: 'rating20' }],
          space_ids: [cuisine],
          template: null,
        },
      ],
    });
    const result = await real(
      () =>
        proposeTypeContents(
          { ai: createGeminiProvider({ apiKey, model }), store, model },
          {
            type_id: recette,
          },
        ),
      skip,
      'de « Proposer avec l’IA »',
    );
    console.log(JSON.stringify(result, null, 2));
    expect(result.fields.map((def) => normalizeWords(def.label))).not.toContain('note');
    expect(result.blocks.some((block) => block.kind === 'table')).toBe(true);
  });
});
