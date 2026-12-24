import type { MemoryEvent, MemoryMode } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { newRepo, renderApp } from './render';

async function japanese() {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Japonais', color: 'pink', description: null });
  const lesson = await repo.createType({ name: 'Leçon', icon: 'book', fields: [] });
  const word = await repo.createType({ name: 'Mot', icon: 'book', fields: [] });
  const kana = await repo.createEntry({
    typeId: lesson.id,
    spaceIds: [space.id],
    title: 'Les kana',
  });
  const neko = await repo.createEntry({ typeId: word.id, spaceIds: [space.id], title: 'Neko' });
  return { repo, space, lesson, word, kana, neko };
}

/** The Memory as the Worker plays it, focused on the entry. */
function memory(answers: Partial<Record<MemoryMode, string>>) {
  return vi.fn((_instruction: string, mode: MemoryMode, onEvent: (event: MemoryEvent) => void) => {
    onEvent({ type: 'step', text: 'Je lis la fiche…' });
    const text = answers[mode];
    if (text !== undefined) onEvent({ type: 'answer', text, mode });
    return Promise.resolve();
  });
}

describe('custom AI actions (spec 8.11, step 7 lot 1)', () => {
  it('lists the app’s « Résumer », adds, changes and removes actions in Réglages', async () => {
    const { repo, lesson } = await japanese();
    const { user } = renderApp('/reglages', repo);

    const card = within(await screen.findByRole('region', { name: 'Actions IA' }));
    expect(await card.findByText('Résumer')).toBeTruthy();
    expect(card.getByText('Fournie')).toBeTruthy();

    await user.click(card.getByRole('button', { name: 'Nouvelle action' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Nouvelle action' }));
    const save = dialog.getByRole('button', { name: 'Enregistrer' });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    await user.type(dialog.getByLabelText('Nom'), 'Fiche mémo');
    await user.type(dialog.getByLabelText('Consigne'), 'Fais une fiche mémo avec 5 exemples.');
    await user.selectOptions(dialog.getByLabelText('Sur'), `type:${lesson.id}`);
    await user.click(save);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await card.findByText('Fiche mémo')).toBeTruthy();
    expect(card.getByText('Fiches « Leçon »')).toBeTruthy();
    expect((await repo.listActions()).map((action) => action.name)).toEqual(['Fiche mémo']);

    // Changing the app's one keeps it under its key.
    await user.click(card.getByRole('button', { name: 'Actions pour « Résumer »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Modifier' }));
    const edit = within(await screen.findByRole('dialog', { name: 'Modifier l’action' }));
    await user.clear(edit.getByLabelText('Nom'));
    await user.type(edit.getByLabelText('Nom'), 'Résumé');
    await user.click(edit.getByRole('button', { name: 'Enregistrer' }));
    expect(await card.findByText('Résumé')).toBeTruthy();
    expect((await repo.listActions()).find((action) => action.builtin)?.name).toBe('Résumé');

    // Removed: the app's one stays hidden, one's own goes.
    await user.click(card.getByRole('button', { name: 'Actions pour « Résumé »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Retirer' }));
    await waitFor(() => expect(card.queryByText('Résumé')).toBeNull());
    await user.click(card.getByRole('button', { name: 'Actions pour « Fiche mémo »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Retirer' }));
    expect(await card.findByText('Aucune action pour l’instant.')).toBeTruthy();
  });

  it('runs an action from the entry’s menu, shows its answer, and widens it', async () => {
    const { repo, lesson, kana } = await japanese();
    await repo.saveAction({
      id: null,
      builtin: null,
      draft: {
        name: 'Fiche mémo',
        instruction: 'Fais une fiche mémo.',
        type_id: lesson.id,
        space_id: null,
        knowledge: 'base',
      },
    });
    const askMemory = memory({
      base: 'Les kana : **hiragana** et katakana.',
      base_general: 'Les kana viennent des kanji.',
    });
    const { user } = renderApp(`/fiches/${kana}`, repo, { askMemory });

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    expect(await screen.findByRole('menuitem', { name: 'Résumer' })).toBeTruthy();
    await user.click(screen.getByRole('menuitem', { name: 'Fiche mémo' }));

    expect(askMemory).toHaveBeenCalledWith(
      'Fais une fiche mémo.',
      'base',
      expect.any(Function),
      expect.any(AbortSignal),
      kana,
    );
    const run = within(await screen.findByRole('region', { name: 'Action « Fiche mémo »' }));
    expect(await run.findByText('hiragana')).toBeTruthy();

    await user.click(run.getByRole('button', { name: 'Élargir à la connaissance générale' }));
    expect(await run.findByText('Les kana viennent des kanji.')).toBeTruthy();
    expect(askMemory).toHaveBeenLastCalledWith(
      'Fais une fiche mémo.',
      'base_general',
      expect.any(Function),
      expect.any(AbortSignal),
      kana,
    );

    await user.click(run.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('region', { name: 'Action « Fiche mémo »' })).toBeNull();
  });

  it('offers an action of a type only on its entries', async () => {
    const { repo, lesson, neko } = await japanese();
    await repo.saveAction({
      id: null,
      builtin: null,
      draft: {
        name: 'Fiche mémo',
        instruction: 'Fais une fiche mémo.',
        type_id: lesson.id,
        space_id: null,
        knowledge: 'base',
      },
    });
    const { user } = renderApp(`/fiches/${neko}`, repo);
    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    expect(await screen.findByRole('menuitem', { name: 'Résumer' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Fiche mémo' })).toBeNull();
  });
});
