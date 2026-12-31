import type { TrainingGenerateRequest, TrainingGenerateResponse } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { newRepo, renderApp } from './render';

const READINGS: Record<string, string> = { ア: 'o', シ: 'si', カ: 'ka' };

async function katakana(labels: string[]) {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Japonais', color: 'red', description: null });
  const skill = await repo.createSkill({ spaceId: space.id, title: 'Katakana' });
  const items = [];
  for (const label of labels) items.push(await repo.addSkillItem(skill, label));
  return { repo, space, skill, items };
}

/** The kana shown by the exercise on screen. */
function shownKana(): string {
  return screen.getByText((_content, element) => element?.getAttribute('lang') === 'ja')
    .textContent;
}

describe('training', () => {
  it('reads katakana without the AI, corrects at once, and keeps the review', async () => {
    const { repo, space, skill, items } = await katakana(['ア', 'シ', 'règles de katakanisation']);
    const { user, router } = renderApp(`/espaces/${space.id}?competence=${skill}`, repo);

    await user.click(await screen.findByRole('button', { name: 'S’entraîner' }));
    const dialog = await screen.findByRole('dialog', { name: 'S’entraîner' });
    expect(within(dialog).getByText(/2 lectures à tirer de tes choses à savoir/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Commencer' }));

    await screen.findByRole('main', { name: 'Entraînement' });
    expect(router.state.location.pathname).toMatch(/^\/entrainements\//);
    for (let index = 0; index < 2; index += 1) {
      expect(await screen.findByText(`Exercice ${index + 1} sur 2`)).toBeTruthy();
      const kana = shownKana();
      await user.type(screen.getByLabelText('Ta réponse, en romaji'), READINGS[kana] ?? '');
      await user.click(screen.getByRole('button', { name: 'Vérifier' }));
      const status = await screen.findByRole('status');
      if (kana === 'シ') {
        expect(status.textContent).toContain('Juste ! On l’écrit aussi « shi ».');
      } else {
        expect(status.textContent).toContain('Pas tout à fait : la réponse est « a ».');
        expect(status.textContent).toContain('Ta réponse : « o »');
      }
      const next = screen.getByRole<HTMLButtonElement>('button', {
        name: index === 0 ? 'Continuer' : 'Voir le bilan',
      });
      await waitFor(() => expect(next.disabled).toBe(false));
      await user.click(next);
    }

    // The review: the score, a session in the Journal, and what to keep, checked.
    expect(await screen.findByText('1 sur 2')).toBeTruthy();
    expect(screen.getByText(/50 % de réponses justes/)).toBeTruthy();
    const evidence = await screen.findByRole<HTMLInputElement>('checkbox', {
      name: 'Preuve pour « Katakana »',
    });
    const check = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Cocher « シ »' });
    expect(evidence.checked).toBe(true);
    expect(check.checked).toBe(true);
    expect(screen.queryByRole('checkbox', { name: 'Cocher « ア »' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Garder' }));
    expect(await screen.findByText('C’est noté.')).toBeTruthy();

    const sessions = await repo.listSessions();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.content_text).toBe('Entraînement Lecture : Katakana : 1 sur 2 juste.');
    expect(await repo.listSkillEvidence(skill)).toMatchObject([
      { entry_id: sessions[0]?.id, note: 'Entraînement : 1 sur 2 juste.' },
    ]);
    expect((await repo.listSkillItems(skill)).map((item) => item.done)).toEqual([
      false,
      true,
      false,
    ]);
    expect(items[1]?.label).toBe('シ');

    await user.click(screen.getByRole('button', { name: 'Retour à l’espace' }));
    expect(router.state.location.search).toBe(`?competence=${skill}`);
  });

  it('keeps nothing when every line is unchecked, and shows the answer of a skipped one', async () => {
    const { repo, space, skill } = await katakana(['カ']);
    const { user } = renderApp(`/espaces/${space.id}?competence=${skill}`, repo);
    await user.click(await screen.findByRole('button', { name: 'S’entraîner' }));
    await user.click(await screen.findByRole('button', { name: 'Commencer' }));

    await user.click(await screen.findByRole('button', { name: 'Je ne sais pas' }));
    expect((await screen.findByRole('status')).textContent).toContain('La réponse est « ka ».');
    const next = screen.getByRole<HTMLButtonElement>('button', { name: 'Voir le bilan' });
    await waitFor(() => expect(next.disabled).toBe(false));
    await user.click(next);

    expect(await screen.findByText('0 sur 1')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /Cocher/ })).toBeNull();
    await user.click(await screen.findByRole('checkbox', { name: 'Preuve pour « Katakana »' }));
    await user.click(screen.getByRole('button', { name: 'Ne rien garder' }));
    expect(await screen.findByText('C’est noté.')).toBeTruthy();
    expect(await repo.listSkillEvidence(skill)).toEqual([]);
  });

  it('offers the AI formats only for a skill without kana to read', async () => {
    const { repo, space, skill } = await katakana(['règles de katakanisation']);
    const { user } = renderApp(`/espaces/${space.id}?competence=${skill}`, repo);
    expect(await screen.findByText('règles de katakanisation')).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: 'S’entraîner' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'S’entraîner' }));
    expect(dialog.getAllByRole('radio', { name: /^(QCM|Flashcards|Défi pratique)/ })).toHaveLength(
      3,
    );
    expect(dialog.queryByRole('radio', { name: /^Reconnaissance/ })).toBeNull();
  });

  it('takes a training up again where it was left, from its entry', async () => {
    const { repo, space, skill, items } = await katakana(['ア', 'カ']);
    const id = await repo.startTraining({
      spaceId: space.id,
      title: 'Lecture : Katakana',
      format: 'recognition',
      generator: 'local',
      knowledge: 'base',
      targetIds: [skill],
      items: [
        {
          kind: 'recognition',
          prompt: { text: 'ア' },
          expected: { answers: ['a'] },
          targets: [items[0]?.id ?? ''],
        },
        {
          kind: 'recognition',
          prompt: { text: 'カ' },
          expected: { answers: ['ka'] },
          targets: [items[1]?.id ?? ''],
        },
      ],
    });
    const first = (await repo.getTraining(id))?.items[0];
    await repo.answerTrainingItem(first?.id ?? '', { text: 'a' }, 'correct');

    const { user } = renderApp(`/fiches/${id}`, repo);
    await user.click(await screen.findByRole('link', { name: 'Reprendre l’entraînement' }));
    expect(await screen.findByText('Exercice 2 sur 2')).toBeTruthy();
    expect(shownKana()).toBe('カ');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('1');

    await user.click(screen.getByRole('link', { name: 'Quitter' }));
    expect(await screen.findByRole('heading', { name: 'Katakana' })).toBeTruthy();
  });
});

/** The training's id, from the screen's path. */
function trainingIdOf(pathname: string): string {
  return pathname.split('/').at(-1) ?? '';
}

/** The `api` Worker writing the training, played by the test. */
function generator(response: TrainingGenerateResponse) {
  return vi.fn((_request: Omit<TrainingGenerateRequest, 'now'>) => Promise.resolve(response));
}

describe('training written by the AI', () => {
  it("asks for a quiz with the space's formats first, corrects it without the AI, and cites the base", async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Japonais', color: 'red', description: null });
    await repo.updateSpace(space.id, { training_formats: ['flashcard', 'mcq'] });
    const skill = await repo.createSkill({ spaceId: space.id, title: 'Particules' });
    const wa = await repo.addSkillItem(skill, 'La particule wa');
    const ga = await repo.addSkillItem(skill, 'La particule ga');
    const lessonType = await repo.createType({ name: 'Cours', icon: 'book', fields: [] });
    const lesson = await repo.createEntry({
      typeId: lessonType.id,
      spaceIds: [space.id],
      title: 'Leçon 3',
    });
    const generateTraining = generator({
      title: 'QCM : les particules',
      knowledge: 'base',
      items: [
        {
          kind: 'mcq',
          prompt: { text: 'Quelle particule marque le thème ?', choices: ['は', 'が', 'を'] },
          expected: { choice: 0, explanation: 'は annonce ce dont on parle.' },
          targets: [wa.id],
          citations: [{ entry_id: lesson, label: 'Leçon 3' }],
        },
        {
          kind: 'mcq',
          prompt: { text: 'Quelle particule marque le sujet ?', choices: ['は', 'が', 'を'] },
          expected: { choice: 1 },
          targets: [ga.id],
          citations: [],
        },
      ],
    });
    const { user, router } = renderApp(`/espaces/${space.id}?competence=${skill}`, repo, {
      generateTraining,
    });

    await user.click(await screen.findByRole('button', { name: 'S’entraîner' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'S’entraîner' }));
    const formats = () =>
      dialog
        .getAllByRole<HTMLInputElement>('radio')
        .filter((radio) => radio.name === 'training-format');
    // The space's formats only, the first one chosen; the others behind « Plus de formats ».
    expect(formats().map((radio) => radio.value)).toEqual(['flashcard', 'mcq']);
    expect(formats()[0]?.checked).toBe(true);
    await user.click(dialog.getByRole('button', { name: 'Plus de formats' }));
    expect(formats().map((radio) => radio.value)).toEqual([
      'flashcard',
      'mcq',
      'practical',
      'open',
      'translation',
      'code',
      'reverse_explanation',
      'handwriting',
    ]);
    // A skill not started yet: easy.
    expect(dialog.getByRole<HTMLInputElement>('radio', { name: 'Facile' }).checked).toBe(true);
    await user.click(dialog.getByRole('radio', { name: /^QCM/ }));
    await user.click(dialog.getByRole('radio', { name: '5' }));
    await user.type(dialog.getByLabelText(/Une demande précise/), 'Des phrases du quotidien');
    await user.click(dialog.getByRole('button', { name: 'Commencer' }));

    await screen.findByRole('main', { name: 'Entraînement' });
    expect(generateTraining).toHaveBeenCalledWith({
      space_id: space.id,
      skill_id: skill,
      entry_id: null,
      item_id: null,
      format: 'mcq',
      count: 5,
      difficulty: 'easy',
      request: 'Des phrases du quotidien',
    });

    expect(await screen.findByText('Quelle particule marque le thème ?')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'は' }));
    await user.click(screen.getByRole('button', { name: 'Vérifier' }));
    expect((await screen.findByRole('status')).textContent).toContain('Juste ! « は »');
    expect(screen.getByText('は annonce ce dont on parle.')).toBeTruthy();
    expect(screen.getByRole('link', { name: '« Leçon 3 »' }).getAttribute('href')).toBe(
      `/fiches/${lesson}`,
    );
    let next = screen.getByRole<HTMLButtonElement>('button', { name: 'Continuer' });
    await waitFor(() => expect(next.disabled).toBe(false));
    await user.click(next);

    await user.click(await screen.findByRole('radio', { name: 'を' }));
    await user.click(screen.getByRole('button', { name: 'Vérifier' }));
    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('Pas tout à fait : la bonne réponse est « が ».');
    expect(status.textContent).toContain('Ton choix : « を »');
    next = screen.getByRole<HTMLButtonElement>('button', { name: 'Voir le bilan' });
    await waitFor(() => expect(next.disabled).toBe(false));
    await user.click(next);

    expect(await screen.findByText('1 sur 2')).toBeTruthy();
    expect(
      (
        await screen.findByRole<HTMLInputElement>('checkbox', {
          name: 'Cocher « La particule wa »',
        })
      ).checked,
    ).toBe(true);
    expect(screen.queryByRole('checkbox', { name: 'Cocher « La particule ga »' })).toBeNull();

    const training = await repo.getTraining(trainingIdOf(router.state.location.pathname));
    expect(training).toMatchObject({ knowledge: 'base', difficulty: 'easy', generator: 'ai' });
    expect(training?.items[0]?.citations).toEqual([{ entry_id: lesson, label: 'Leçon 3' }]);
    expect(training?.items[1]?.answer).toMatchObject({ choice: 2 });
  });

  it('sets a practical challenge from an entry, labelled general, with a note, a link and a screenshot', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Guitare', color: 'amber', description: null });
    const lessonType = await repo.createType({ name: 'Cours', icon: 'book', fields: [] });
    const lesson = await repo.createEntry({
      typeId: lessonType.id,
      spaceIds: [space.id],
      title: 'Les accords ouverts',
    });
    const generateTraining = generator({
      title: 'Défi : Em7 et G',
      knowledge: 'base_general',
      items: [
        {
          kind: 'practical',
          prompt: { text: 'Enchaîne Em7 et G dix fois de suite.', general: true },
          expected: {
            answer: 'Le son ne coupe pas au changement.',
            rubric: 'Le son ne coupe pas au changement.',
            explanation: 'Garde les doigts 3 et 4 posés.',
          },
          targets: [lesson],
          citations: [],
        },
      ],
    });
    const { user, router } = renderApp(`/fiches/${lesson}`, repo, { generateTraining });

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'S’entraîner' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'S’entraîner' }));
    await user.click(dialog.getByRole('radio', { name: /^Défi pratique/ }));
    expect(dialog.getByRole<HTMLInputElement>('radio', { name: '1' }).checked).toBe(true);
    await user.click(dialog.getByRole('button', { name: 'Commencer' }));

    expect(await screen.findByText('Enchaîne Em7 et G dix fois de suite.')).toBeTruthy();
    expect(generateTraining.mock.calls[0]?.[0]).toMatchObject({
      skill_id: null,
      entry_id: lesson,
      format: 'practical',
      count: 1,
      difficulty: 'medium',
    });
    // Said once, on the exercise itself.
    expect(screen.getAllByText('Connaissance générale')).toHaveLength(1);
    expect(screen.getByText('Le son ne coupe pas au changement.')).toBeTruthy();
    await user.type(screen.getByLabelText('Une note (facultatif)'), 'Le G coince encore');
    await user.type(screen.getByLabelText('Un lien (facultatif)'), 'https://example.com/video');
    await user.upload(
      screen.getByLabelText('Une capture d’écran (facultatif)'),
      new File(['png'], 'main.png', { type: 'image/png' }),
    );
    expect(screen.getByText('Capture jointe : main.png')).toBeTruthy();
    const group = within(screen.getByRole('group', { name: 'Comment ça s’est passé ?' }));
    await user.click(group.getByRole('button', { name: 'Presque' }));

    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('Presque');
    expect(status.textContent).toContain('Le G coince encore');
    expect(status.textContent).toContain('Capture jointe : main.png');
    const next = screen.getByRole<HTMLButtonElement>('button', { name: 'Voir le bilan' });
    await waitFor(() => expect(next.disabled).toBe(false));
    await user.click(next);
    expect(await screen.findByText('0,5 sur 1')).toBeTruthy();

    const id = trainingIdOf(router.state.location.pathname);
    const training = await repo.getTraining(id);
    const files = await repo.listEntryFiles(id);
    expect(files.map((file) => file.name)).toEqual(['main.png']);
    expect(training?.items[0]).toMatchObject({
      result: 'partial',
      answer: { text: 'Le G coince encore', link: 'https://example.com/video' },
      answer_file_id: files[0]?.id,
    });
    expect(training?.knowledge).toBe('base_general');

    // Aimed at an entry: back to it, not to a skill panel.
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Quitter' }).getAttribute('href')).toBe(
        `/fiches/${lesson}`,
      ),
    );
    await user.click(screen.getByRole('link', { name: 'Quitter' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/fiches/${lesson}`));
  });

  it('turns a flashcard from the next step, on the thing to know proposed', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Guitare', color: 'amber', description: null });
    const skill = await repo.createSkill({ spaceId: space.id, title: 'Accords' });
    const em7 = await repo.addSkillItem(skill, 'Accord de Em7');
    const generateTraining = generator({
      title: 'Flashcards : Em7',
      knowledge: 'base',
      items: [
        {
          kind: 'flashcard',
          prompt: { text: 'Les doigts de Em7 ?' },
          expected: {
            answer: 'Majeur et annulaire sur la corde de La et de Ré',
            explanation: 'Deux doigts seulement.',
          },
          targets: [em7.id],
          citations: [],
        },
      ],
    });
    const { user } = renderApp('/', repo, { generateTraining });

    await user.click(
      await screen.findByRole('button', { name: 'S’entraîner sur « Accord de Em7 »' }),
    );
    const dialog = within(await screen.findByRole('dialog', { name: 'S’entraîner' }));
    await user.click(dialog.getByRole('radio', { name: /^Flashcards/ }));
    await user.click(dialog.getByRole('button', { name: 'Commencer' }));

    expect(await screen.findByText('Les doigts de Em7 ?')).toBeTruthy();
    expect(generateTraining.mock.calls[0]?.[0]).toMatchObject({
      skill_id: skill,
      item_id: em7.id,
      format: 'flashcard',
      count: 10,
    });
    expect(screen.queryByText(/Majeur et annulaire/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Voir la réponse' }));
    expect(screen.getByText('Majeur et annulaire sur la corde de La et de Ré')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Je savais' }));
    expect((await screen.findByRole('status')).textContent).toContain('Réussi');
    const next = screen.getByRole<HTMLButtonElement>('button', { name: 'Voir le bilan' });
    await waitFor(() => expect(next.disabled).toBe(false));
    await user.click(next);
    expect(await screen.findByText('1 sur 1')).toBeTruthy();
    expect(
      (await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Preuve pour « Accords »' }))
        .checked,
    ).toBe(true);
  });

  it('keeps the formats of a space, in the order ticked', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Guitare', color: 'amber', description: null });
    const { user } = renderApp(`/espaces/${space.id}/reglages`, repo);
    const card = within(
      (await screen.findByRole('heading', { name: 'Formats d’entraînement' })).closest(
        'section',
      ) as HTMLElement,
    );
    await user.click(card.getByRole('checkbox', { name: /^Défi pratique/ }));
    await waitFor(async () =>
      expect((await repo.listSpaces())[0]?.training_formats).toEqual(['practical']),
    );
    await user.click(card.getByRole('checkbox', { name: /^QCM/ }));
    await waitFor(async () =>
      expect((await repo.listSpaces())[0]?.training_formats).toEqual(['practical', 'mcq']),
    );
    expect(card.getByRole('checkbox', { name: /^Code/ })).toBeTruthy();
    expect(card.queryByText('Bientôt')).toBeNull();
    await user.click(card.getByRole('checkbox', { name: /^Défi pratique/ }));
    await waitFor(async () =>
      expect((await repo.listSpaces())[0]?.training_formats).toEqual(['mcq']),
    );
  });
});
