import type { TrainingGenerateResponse } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { newRepo, renderApp } from './render';

describe('a training from the exercises of a document (step 5 lot 4)', () => {
  it('takes the exercises of a PDF of the entry, from page to page, with their numbers', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Japonais', color: 'red', description: null });
    const sheetType = await repo.createType({ name: 'Ressource', icon: 'book', fields: [] });
    const sheet = await repo.createEntry({
      typeId: sheetType.id,
      spaceIds: [space.id],
      title: 'Fiche 3 : les particules',
    });
    const file = await repo.addFile(
      sheet,
      new File(['%PDF'], 'fiche-3.pdf', { type: 'application/pdf' }),
    );
    await repo.saveFilePages(file.id, ['Exercice 1…', 'Exercice 2…', 'Corrigé']);
    const citation = { entry_id: sheet, label: 'fiche-3.pdf, p. 1', file_id: file.id, page: 1 };
    const generateTraining = vi.fn((): Promise<TrainingGenerateResponse> =>
      Promise.resolve({
        title: 'Fiche 3',
        knowledge: 'base',
        items: [
          {
            kind: 'mcq',
            prompt: {
              text: 'Quelle particule marque le thème ?',
              choices: ['が', 'は'],
              label: 'Exercice 1 a',
            },
            expected: { choice: 1, answer_source: 'document' },
            targets: [],
            citations: [citation],
          },
          {
            kind: 'open',
            prompt: { text: 'Complète : ねこ___ねる', label: 'Exercice 1 b' },
            expected: { answer: 'が', answer_source: 'ai' },
            rubric: 'が',
            targets: [],
            citations: [citation],
          },
          {
            kind: 'open',
            prompt: { text: 'Complète : わたし___がくせい', label: 'Exercice 1 c' },
            expected: { answer: 'は', answer_source: 'ai' },
            rubric: 'は',
            targets: [],
            citations: [citation],
          },
        ],
      }),
    );
    const { user } = renderApp(`/fiches/${sheet}`, repo, { generateTraining });

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'S’entraîner' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'S’entraîner' }));
    expect(dialog.getByRole<HTMLInputElement>('radio', { name: /^Écrits par l’IA/ }).checked).toBe(
      true,
    );
    await user.click(dialog.getByRole('radio', { name: /^Tirés de fiche-3\.pdf/ }));
    expect(dialog.getByText(/Les exercices de « fiche-3\.pdf », à faire ici/)).toBeTruthy();
    // The form of each exercise is the document's, and so is its difficulty.
    expect(dialog.queryByRole('radio', { name: /^QCM/ })).toBeNull();
    expect(dialog.queryByRole('radio', { name: 'Facile' })).toBeNull();
    await user.type(dialog.getByLabelText('De la page'), '2');
    await user.type(dialog.getByLabelText('à la page'), '1');
    await user.click(dialog.getByRole('radio', { name: '5' }));
    await user.click(dialog.getByRole('button', { name: 'Commencer' }));

    expect(await screen.findByText('Quelle particule marque le thème ?')).toBeTruthy();
    expect(generateTraining.mock.calls[0]).toMatchObject([
      {
        entry_id: sheet,
        skill_id: null,
        file_id: file.id,
        page_from: 1,
        page_to: 2,
        count: 5,
      },
    ]);
    expect(screen.getByText('Exercice 1 a')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'は' }));
    await user.click(screen.getByRole('button', { name: 'Vérifier' }));
    let next = screen.getByRole<HTMLButtonElement>('button', { name: 'Continuer' });
    await waitFor(() => expect(next.disabled).toBe(false));
    await user.click(next);

    expect(await screen.findByText('Exercice 1 b')).toBeTruthy();
    await user.type(screen.getByLabelText('Ta réponse'), 'が');
    await user.click(screen.getByRole('button', { name: 'Valider' }));
    expect(await screen.findByText('Exercice 1 c')).toBeTruthy();
    await user.type(screen.getByLabelText('Ta réponse'), 'が');
    next = screen.getByRole<HTMLButtonElement>('button', { name: 'Valider' });
    await user.click(next);

    // The open answers wait for the correction; the document has no key for them.
    await screen.findByRole('heading', { name: 'Correction par l’IA' });
    await user.click(screen.getByRole('button', { name: 'Corriger moi-même' }));
    expect(screen.getAllByText(/Réponse proposée par l’IA/)).toHaveLength(2);
  });
});
