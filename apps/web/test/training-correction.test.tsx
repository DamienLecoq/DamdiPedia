import type {
  NewTrainingItem,
  TrainingCorrectRequest,
  TrainingCorrectResponse,
} from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Repo } from '@/data/repo';
import { ApiError } from '@/lib/api';
import { newRepo, renderApp } from './render';

/** A training of the AI, started in a new space, and its screen. */
async function started(items: NewTrainingItem[], format: NewTrainingItem['kind']) {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Japonais', color: 'red', description: null });
  const lessonType = await repo.createType({ name: 'Cours', icon: 'book', fields: [] });
  const lesson = await repo.createEntry({
    typeId: lessonType.id,
    spaceIds: [space.id],
    title: 'Leçon 4',
  });
  const id = await repo.startTraining({
    spaceId: space.id,
    title: 'Phrases avec が',
    format,
    generator: 'ai',
    knowledge: 'base',
    targetIds: [lesson],
    items: items.map((item) => ({
      ...item,
      citations: [{ entry_id: lesson, label: 'Leçon 4 : が, 1:15', start_s: 75 }],
    })),
  });
  return { repo, id, lesson };
}

function translation(text: string, answer: string): NewTrainingItem {
  return {
    kind: 'translation',
    prompt: { text },
    expected: { answer, explanation: 'が marque le sujet.' },
    rubric: 'が après le sujet.',
    targets: [],
  };
}

/** The AI's correction, as the mock answers it: from the exercises stored, by position. */
function corrector(
  repo: Repo,
  answers: Record<number, Omit<TrainingCorrectResponse['corrections'][number], 'item_id'>>,
) {
  return vi.fn(async (request: TrainingCorrectRequest): Promise<TrainingCorrectResponse> => {
    const training = await repo.getTraining(request.training_id);
    return {
      corrections: (training?.items ?? []).flatMap((item) => {
        const given = answers[item.position];
        return given ? [{ item_id: item.id, ...given }] : [];
      }),
    };
  });
}

describe('correction by the AI (spec 8.10)', () => {
  it('keeps typed and paper answers, sends the photo, and shows the correction before the review', async () => {
    const { repo, id } = await started(
      [
        translation('Traduis : le chat dort.', 'ねこがねる'),
        translation('Traduis : je suis étudiant.', 'わたしはがくせいです'),
        translation('Traduis : il pleut.', 'あめがふる'),
      ],
      'translation',
    );
    const correctTraining = vi.fn((request: TrainingCorrectRequest) => {
      const photo = request.photo_ids[0] ?? null;
      return corrector(repo, {
        1: { result: 'partial', feedback: 'Avec が : neko ga neru.', read: null, file_id: null },
        2: {
          result: 'correct',
          feedback: 'Bien écrit.',
          read: 'わたしはがくせいです',
          file_id: photo,
        },
      })(request);
    });
    const { user } = renderApp(`/entrainements/${id}`, repo, { correctTraining });

    // Typed: kept for the end, nothing said of it yet.
    expect(await screen.findByText('Traduis')).toBeTruthy();
    expect(screen.getByText('Exercice 1 sur 3')).toBeTruthy();
    await user.type(screen.getByLabelText('Ta réponse'), 'neko wa neru');
    await user.click(screen.getByRole('button', { name: 'Valider' }));
    expect(await screen.findByText('Exercice 2 sur 3')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(
      'Réponse gardée : l’IA la corrigera à la fin.',
    );

    // On paper.
    await user.click(screen.getByRole('button', { name: 'Sur papier' }));
    expect(await screen.findByText('Exercice 3 sur 3')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(
      'Réponse sur papier : tu la prendras en photo à la fin.',
    );

    // Not known: the answer expected at once.
    await user.click(screen.getByRole('button', { name: 'Je ne sais pas' }));
    expect((await screen.findByRole('status')).textContent).toContain(
      'La réponse est « あめがふる ».',
    );
    // Answers wait for the AI: the correction comes before the review.
    const next = screen.getByRole<HTMLButtonElement>('button', { name: 'Continuer' });
    await waitFor(() => expect(next.disabled).toBe(false));
    await user.click(next);

    // The correction: a photo of the paper first.
    expect(await screen.findByRole('heading', { name: 'Correction par l’IA' })).toBeTruthy();
    expect(screen.getByText(/2 réponses à corriger/)).toBeTruthy();
    expect(screen.getByText(/L’exercice 2\. Prends ta feuille en photo/)).toBeTruthy();
    const correct = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Corriger mes réponses',
    });
    expect(correct.disabled).toBe(true);
    await user.upload(
      screen.getByLabelText('Photo de tes réponses sur papier'),
      new File(['jpeg'], 'feuille.jpg', { type: 'image/jpeg' }),
    );
    expect(screen.getByText('Photo : feuille.jpg')).toBeTruthy();
    await user.click(correct);

    // What the AI said, then the review.
    expect(await screen.findByRole('heading', { name: 'La correction' })).toBeTruthy();
    const files = await repo.listEntryFiles(id);
    expect(files.map((file) => file.name)).toEqual(['feuille.jpg']);
    expect(correctTraining).toHaveBeenCalledWith({ training_id: id, photo_ids: [files[0]?.id] });
    expect(screen.getByText('Avec が : neko ga neru.')).toBeTruthy();
    expect(screen.getByText('Ta réponse : « neko wa neru »')).toBeTruthy();
    expect(screen.getByText('Lu sur ta photo : « わたしはがくせいです »')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: '« Leçon 4 : が, 1:15 »' })).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Voir le bilan' }));
    expect(await screen.findByText('1,5 sur 3')).toBeTruthy();

    const training = await repo.getTraining(id);
    expect(training?.items.map((item) => item.result)).toEqual(['partial', 'correct', 'skipped']);
    expect(training?.items[1]).toMatchObject({
      answer: { text: '', paper: true, read: 'わたしはがくせいです' },
      answer_file_id: files[0]?.id,
      feedback: 'Bien écrit.',
    });
  });

  it('writes by hand, and corrects oneself when the AI cannot', async () => {
    const { repo, id } = await started(
      [
        {
          kind: 'handwriting',
          prompt: { text: 'Écris en hiragana : sakura' },
          expected: { answer: 'さくら', explanation: 'Trois kana.' },
          targets: [],
        },
      ],
      'handwriting',
    );
    const correctTraining = vi.fn(() =>
      Promise.reject(
        new ApiError('ai_quota', 'Quota IA du jour atteint. Tes réponses sont gardées.'),
      ),
    );
    const { user } = renderApp(`/entrainements/${id}`, repo, { correctTraining });

    expect(await screen.findByText('Écris à la main')).toBeTruthy();
    expect(screen.getByText(/avec le numéro 1 à côté/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'C’est écrit' }));
    await screen.findByRole('heading', { name: 'Correction par l’IA' });
    await user.upload(
      screen.getByLabelText('Photo de tes réponses sur papier'),
      new File(['png'], 'sakura.png', { type: 'image/png' }),
    );
    await user.click(screen.getByRole('button', { name: 'Corriger mes réponses' }));
    expect(await screen.findByText(/Tes réponses sont gardées/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Corriger moi-même' }));
    expect(screen.getByText('Ta réponse sur papier')).toBeTruthy();
    expect(screen.getByText('さくら')).toBeTruthy();
    const group = within(screen.getByRole('group', { name: 'C’était juste ?' }));
    await user.click(group.getByRole('button', { name: 'Juste' }));

    expect(await screen.findByRole('heading', { name: 'La correction' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Voir le bilan' }));
    expect(await screen.findByText('1 sur 1')).toBeTruthy();
    expect((await repo.getTraining(id))?.items[0]?.result).toBe('correct');
  });
});
