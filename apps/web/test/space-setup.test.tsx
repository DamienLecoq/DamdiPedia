import {
  EMPTY_VIEW_CONFIG,
  type SetupProposal,
  type SetupProposalRequest,
  type SetupQuestionsRequest,
  type SetupQuestionsResponse,
} from '@damdipedia/shared';
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/lib/api';
import { newRepo, renderApp } from './render';

const QUESTIONS: SetupQuestionsResponse = {
  questions: [
    {
      text: 'Que veux-tu suivre dans cet espace ?',
      examples: ['Des morceaux', 'Des exercices de technique'],
    },
    { text: 'Comment sais-tu où tu en es ?', examples: ['Un statut', 'Une note'] },
    { text: 'Que veux-tu garder de chaque exercice ?', examples: [] },
  ],
};

/** The new type's id in the proposal: the creation gives it another one. */
const EXERCISE = '5d1c2b3a-0000-4000-8000-000000000001';

function proposal(songId: string): SetupProposal {
  return {
    types: [
      {
        id: EXERCISE,
        name: 'Exercice',
        icon: 'dumbbell',
        reason: 'Tu travailles ta technique à part des morceaux.',
        blocks: [],
        fields: [
          {
            key: 'statut',
            label: 'Statut',
            kind: 'status',
            options: [
              { value: 'a_travailler', label: 'À travailler' },
              { value: 'en_cours', label: 'En cours' },
              { value: 'acquis', label: 'Acquis' },
            ],
          },
          { key: 'tempo', label: 'Tempo', kind: 'number', unit: 'bpm', min: 40, max: 240 },
          { key: 'video', label: 'Vidéo', kind: 'youtube' },
        ],
      },
    ],
    reuse: [{ type_id: songId, reason: 'Tes morceaux ont déjà leur type.' }],
    views: [
      {
        name: 'Par statut',
        layout: 'table',
        type_id: EXERCISE,
        config: {
          ...EMPTY_VIEW_CONFIG,
          filters: [{ key: 'statut', op: 'is', value: ['en_cours', 'acquis'] }],
          group_by: 'statut',
          hidden: ['$created', 'video'],
        },
        reason: 'Tu vois d’un coup d’œil où tu en es.',
      },
    ],
    skills: [],
  };
}

/** An account with a "Morceau" type, and the `api` Worker's two calls, played by the test. */
async function setup(answer?: (songId: string) => Promise<SetupProposal>) {
  const repo = newRepo();
  const song = await repo.createType({ name: 'Morceau', icon: 'music', fields: [] });
  const api = {
    setupQuestions: vi.fn((_request: SetupQuestionsRequest) => Promise.resolve(QUESTIONS)),
    setupProposal: vi.fn((_request: SetupProposalRequest) =>
      answer ? answer(song.id) : Promise.resolve(proposal(song.id)),
    ),
  };
  const rendered = renderApp('/', repo, api);
  return { ...rendered, repo, api, songId: song.id };
}

function sidebar() {
  return within(screen.getByRole('navigation', { name: 'Navigation principale' }));
}

function dialog() {
  return within(screen.getByRole('dialog'));
}

type User = Awaited<ReturnType<typeof setup>>['user'];

/** Opens « Nouvel espace », names it and goes on with the AI, up to the first question. */
async function startWithAi(user: User, description = '') {
  await user.click(await sidebar().findByRole('button', { name: 'Nouvel espace' }));
  const start = within(await screen.findByRole('dialog', { name: 'Nouvel espace' }));
  await user.type(start.getByLabelText('Nom'), 'Guitare');
  if (description) await user.type(start.getByLabelText(/Une phrase de contexte/), description);
  await user.click(start.getByRole('button', { name: 'Continuer avec l’IA' }));
  await screen.findByRole('dialog', { name: 'Que veux-tu suivre dans cet espace ?' });
}

async function skipQuestions(user: User, count: number) {
  for (let index = 0; index < count; index += 1) {
    await user.click(dialog().getByRole('button', { name: 'Je ne sais pas' }));
  }
}

describe('guided space creation', () => {
  it('asks its questions one at a time, then creates the space with the reviewed types', async () => {
    const { user, repo, api, songId } = await setup();
    await startWithAi(user, 'Folk, au médiator');
    expect(api.setupQuestions).toHaveBeenCalledWith({
      name: 'Guitare',
      description: 'Folk, au médiator',
    });

    // Question 1: two examples added to the answer, Enter goes on.
    expect(dialog().getByText('Question 1 sur 3')).toBeTruthy();
    await user.click(dialog().getByRole('button', { name: 'Des morceaux' }));
    await user.click(dialog().getByRole('button', { name: 'Des exercices de technique' }));
    const answer = dialog().getByRole('textbox', { name: 'Ta réponse' });
    expect((answer as HTMLTextAreaElement).value).toBe('Des morceaux, des exercices de technique');
    await user.keyboard('{Enter}');

    await screen.findByRole('dialog', { name: 'Comment sais-tu où tu en es ?' });
    expect(dialog().getByText('Question 2 sur 3')).toBeTruthy();
    await user.click(dialog().getByRole('button', { name: 'Je ne sais pas' }));

    await screen.findByRole('dialog', { name: 'Que veux-tu garder de chaque exercice ?' });
    expect(dialog().queryByRole('button', { name: 'Arrêter les questions' })).toBeNull();
    await user.type(dialog().getByRole('textbox', { name: 'Ta réponse' }), 'Le tempo');
    await user.click(dialog().getByRole('button', { name: 'Voir la proposition' }));

    await screen.findByRole('dialog', { name: 'Vérifie avant de créer' });
    expect(api.setupProposal).toHaveBeenCalledWith({
      name: 'Guitare',
      description: 'Folk, au médiator',
      answers: [
        {
          question: 'Que veux-tu suivre dans cet espace ?',
          answer: 'Des morceaux, des exercices de technique',
        },
        { question: 'Comment sais-tu où tu en es ?', answer: null },
        { question: 'Que veux-tu garder de chaque exercice ?', answer: 'Le tempo' },
      ],
    });
    expect(dialog().getByText('L’espace « Guitare » sera créé.')).toBeTruthy();
    expect(dialog().getByText('Champs : Statut, Tempo, Vidéo')).toBeTruthy();
    expect(
      dialog().getByRole('checkbox', { name: 'Utiliser aussi ton type « Morceau »' }),
    ).toHaveProperty('checked', true);

    expect(dialog().getByRole('checkbox', { name: 'Créer la vue « Par statut »' })).toBeTruthy();
    expect(dialog().getByText('Tableau · Exercice · regroupée par statut · 1 filtre')).toBeTruthy();

    // The type renamed, a field renamed, another left out, a choice renamed.
    const [typeDetails] = dialog().getAllByRole('button', { name: 'Détails' });
    if (!typeDetails) throw new Error('No details');
    await user.click(typeDetails);
    expect(dialog().getByText('Tu travailles ta technique à part des morceaux.')).toBeTruthy();
    const typeName = dialog().getByLabelText('Nom du type');
    await user.clear(typeName);
    await user.type(typeName, 'Exercice technique');
    await user.click(dialog().getByRole('checkbox', { name: 'Garder le champ « Vidéo »' }));
    const tempo = dialog().getAllByRole('textbox', { name: 'Nom du champ' })[1];
    if (!tempo) throw new Error('No Tempo field');
    await user.clear(tempo);
    await user.type(tempo, 'BPM');
    expect(dialog().getByText('Nombre · bpm · de 40 à 240')).toBeTruthy();
    const mastered = dialog().getByRole('textbox', { name: 'Choix 3' });
    await user.clear(mastered);
    await user.type(mastered, 'Maîtrisé');
    expect(
      dialog().getByRole('checkbox', { name: 'Créer le type « Exercice technique »' }),
    ).toBeTruthy();
    expect(dialog().getByText('Champs : Statut, BPM')).toBeTruthy();

    await user.click(dialog().getByRole('button', { name: 'Tout valider' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Guitare' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();

    const [space] = await repo.listSpaces();
    expect(space).toMatchObject({ name: 'Guitare', description: 'Folk, au médiator' });
    const exercise = (await repo.listTypes()).find((type) => type.name === 'Exercice technique');
    expect(exercise).toMatchObject({
      icon: 'dumbbell',
      fields: [
        {
          key: 'statut',
          label: 'Statut',
          kind: 'status',
          options: [
            { value: 'a_travailler', label: 'À travailler' },
            { value: 'en_cours', label: 'En cours' },
            { value: 'maitrise', label: 'Maîtrisé' },
          ],
        },
        { key: 'bpm', label: 'BPM', kind: 'number', unit: 'bpm', min: 40, max: 240 },
      ],
    });
    const proposed = (await repo.listTypeSpaces())
      .filter((link) => link.space_id === space?.id)
      .map((link) => link.type_id);
    expect(proposed.sort()).toEqual([songId, exercise?.id].sort());
    // The view follows the choice renamed and the field left out.
    expect(
      (await repo.listViews(space?.id ?? '')).map(({ name, type_id, config }) => ({
        name,
        type_id,
        config,
      })),
    ).toEqual([
      {
        name: 'Par statut',
        type_id: exercise?.id,
        config: {
          ...EMPTY_VIEW_CONFIG,
          filters: [{ key: 'statut', op: 'is', value: ['en_cours', 'maitrise'] }],
          group_by: 'statut',
          hidden: ['$created'],
        },
      },
    ]);
  });

  it('stops the questions on demand, and creates only what stays checked', async () => {
    const { user, repo, api, songId } = await setup();
    await startWithAi(user);
    expect(api.setupQuestions).toHaveBeenCalledWith({ name: 'Guitare', description: null });

    await user.type(dialog().getByRole('textbox', { name: 'Ta réponse' }), 'Des morceaux');
    await user.click(dialog().getByRole('button', { name: 'Arrêter les questions' }));
    await screen.findByRole('dialog', { name: 'Vérifie avant de créer' });
    expect(api.setupProposal).toHaveBeenCalledWith({
      name: 'Guitare',
      description: null,
      answers: [{ question: 'Que veux-tu suivre dans cet espace ?', answer: 'Des morceaux' }],
    });

    await user.click(
      dialog().getByRole('checkbox', { name: 'Utiliser aussi ton type « Morceau »' }),
    );
    await user.click(dialog().getByRole('button', { name: 'Valider (2)' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Guitare' })).toBeTruthy();

    const [space] = await repo.listSpaces();
    const links = (await repo.listTypeSpaces()).filter((link) => link.space_id === space?.id);
    expect(links).toHaveLength(1);
    expect(links[0]?.type_id).not.toBe(songId);
    expect((await repo.listViews(space?.id ?? '')).map((view) => view.type_id)).toEqual([
      links[0]?.type_id,
    ]);
  });

  it('blocks the validation while a kept type has no name', async () => {
    const { user } = await setup();
    await startWithAi(user);
    await skipQuestions(user, 3);
    await screen.findByRole('dialog', { name: 'Vérifie avant de créer' });

    const [typeDetails] = dialog().getAllByRole('button', { name: 'Détails' });
    if (!typeDetails) throw new Error('No details');
    await user.click(typeDetails);
    await user.clear(dialog().getByLabelText('Nom du type'));
    expect(dialog().getByText('Le type a besoin d’un nom.')).toBeTruthy();
    expect(dialog().getByRole('alert').textContent).toContain('Un nom manque');
    expect(dialog().getByRole('button', { name: 'Tout valider' })).toHaveProperty('disabled', true);

    await user.click(dialog().getByRole('checkbox', { name: 'Créer le type « Sans titre »' }));
    expect(dialog().queryByRole('alert')).toBeNull();
    expect(dialog().getByRole('button', { name: 'Valider (1)' })).toHaveProperty('disabled', false);
  });

  it('offers to start empty when the AI quota is used up', async () => {
    const { user, repo, api } = await setup();
    api.setupQuestions.mockRejectedValueOnce(new ApiError('ai_quota', 'Quota'));
    await user.click(await sidebar().findByRole('button', { name: 'Nouvel espace' }));
    await user.type(await screen.findByLabelText('Nom'), 'Guitare');
    await user.click(dialog().getByRole('button', { name: 'Continuer avec l’IA' }));

    await screen.findByRole('dialog', { name: 'L’IA n’a pas abouti' });
    expect(dialog().getByRole('alert').textContent).toContain('Quota IA du jour atteint');
    expect(dialog().queryByRole('button', { name: 'Réessayer' })).toBeNull();
    await user.click(dialog().getByRole('button', { name: 'Commencer vide' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Guitare' })).toBeTruthy();
    expect(await repo.listTypeSpaces()).toEqual([]);
  });

  it('tries the proposal again when the AI was busy', async () => {
    const { user, api } = await setup();
    api.setupProposal.mockRejectedValueOnce(new ApiError('ai_busy', 'Erreur'));
    await startWithAi(user);
    await skipQuestions(user, 3);

    await screen.findByRole('dialog', { name: 'L’IA n’a pas abouti' });
    expect(dialog().getByRole('alert').textContent).toContain('surchargée ou trop lente');
    await user.click(dialog().getByRole('button', { name: 'Réessayer' }));

    await screen.findByRole('dialog', { name: 'Vérifie avant de créer' });
    expect(api.setupProposal).toHaveBeenCalledTimes(2);
    expect(api.setupProposal.mock.calls[1]?.[0].answers.map((given) => given.answer)).toEqual([
      null,
      null,
      null,
    ]);
    expect(dialog().getByRole('checkbox', { name: 'Créer le type « Exercice »' })).toBeTruthy();
  });

  it('says when there is nothing to propose, and creates the space alone', async () => {
    const { user, repo } = await setup(() =>
      Promise.resolve({ types: [], reuse: [], views: [], skills: [] }),
    );
    await startWithAi(user);
    await skipQuestions(user, 3);

    await screen.findByRole('dialog', { name: 'Vérifie avant de créer' });
    expect(dialog().getByText(/L’IA n’a rien trouvé à proposer/)).toBeTruthy();
    await user.click(dialog().getByRole('button', { name: 'Commencer vide' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Guitare' })).toBeTruthy();
    expect(await repo.listTypeSpaces()).toEqual([]);
  });

  it('creates the skills kept, with their things to know, units and prerequisites', async () => {
    const kana = '7b000000-0000-4000-8000-000000000001';
    const hiragana = '7b000000-0000-4000-8000-000000000002';
    const katakana = '7b000000-0000-4000-8000-000000000003';
    const skill = (
      id: string,
      title: string,
      items: string[],
      partOf: string | null,
      after: string[],
    ) => ({ id, title, items, part_of: partOf, after, reason: '' });
    const { user, repo } = await setup(() =>
      Promise.resolve({
        types: [],
        reuse: [],
        views: [],
        skills: [
          skill(kana, 'Kana', ['Allongements', 'Combinaisons'], null, []),
          skill(hiragana, 'Hiragana', ['présentation'], kana, []),
          skill(katakana, 'Katakana', ['présentation', 'noms propres étrangers'], kana, [hiragana]),
        ],
      }),
    );
    await startWithAi(user);
    await skipQuestions(user, 3);

    await screen.findByRole('dialog', { name: 'Vérifie avant de créer' });
    expect(
      dialog().getByText('Partie de « Kana » · Après « Hiragana » · 2 choses à savoir'),
    ).toBeTruthy();
    const line = dialog().getByRole('checkbox', { name: 'Créer la compétence « Katakana »' });
    const item = within(line.closest('li') as HTMLElement);
    await user.click(item.getByRole('button', { name: 'Détails' }));
    await user.click(item.getByRole('checkbox', { name: 'Garder « noms propres étrangers »' }));
    await user.click(dialog().getByRole('button', { name: 'Tout valider' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Guitare' })).toBeTruthy();
    const skills = await repo.listSkills();
    expect(skills.map((one) => [one.title, one.items_total])).toEqual([
      ['Kana', 2],
      ['Hiragana', 1],
      ['Katakana', 1],
    ]);
    const id = (title: string) => skills.find((one) => one.title === title)?.id;
    expect(
      (await repo.listSkillLinks()).map((link) => [link.from_id, link.kind, link.to_id]),
    ).toEqual([
      [id('Hiragana'), 'part_of', id('Kana')],
      [id('Katakana'), 'part_of', id('Kana')],
      [id('Hiragana'), 'prerequisite_of', id('Katakana')],
    ]);
  });

  it('keeps the training formats checked, in the order proposed', async () => {
    const { user, repo } = await setup(() =>
      Promise.resolve({
        types: [],
        reuse: [],
        views: [],
        skills: [],
        training_formats: [
          { format: 'practical', reason: 'La guitare se travaille les mains sur le manche.' },
          { format: 'flashcard', reason: '' },
          { format: 'mcq', reason: 'Pour la théorie des accords.' },
        ],
      }),
    );
    await startWithAi(user);
    await skipQuestions(user, 3);

    await screen.findByRole('dialog', { name: 'Vérifie avant de créer' });
    expect(dialog().getByText('La guitare se travaille les mains sur le manche.')).toBeTruthy();
    // Without a reason, what the format is.
    expect(dialog().getByText('Recto, verso : tu dis si tu savais')).toBeTruthy();
    await user.click(
      dialog().getByRole('checkbox', { name: 'S’entraîner d’abord en « Flashcards »' }),
    );
    await user.click(dialog().getByRole('button', { name: 'Valider (2)' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Guitare' })).toBeTruthy();
    const [space] = await repo.listSpaces();
    expect(space?.training_formats).toEqual(['practical', 'mcq']);
  });

  it('starts empty from a question, without asking for a proposal', async () => {
    const { user, repo, api } = await setup();
    await startWithAi(user);
    await user.click(dialog().getByRole('button', { name: 'Commencer vide' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Guitare' })).toBeTruthy();
    expect(api.setupProposal).not.toHaveBeenCalled();
    expect((await repo.listSpaces()).map((space) => space.name)).toEqual(['Guitare']);
  });
});
