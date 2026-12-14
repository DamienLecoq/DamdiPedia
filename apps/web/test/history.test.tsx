import { screen, waitFor, within } from '@testing-library/react';
import { textToDoc } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { VERSION_PAUSE_MS } from '../src/data/repo';
import { newRepo, renderApp } from './render';

/** A notion in UE5, written then changed again after a pause: one version kept. */
async function notion() {
  const repo = newRepo();
  const ue5 = await repo.createSpace({ name: 'UE5', color: 'blue', description: null });
  const type = await repo.createType({ name: 'Notion', icon: 'book-open', fields: [] });
  const id = await repo.createEntry({ typeId: type.id, spaceIds: [ue5.id], title: 'Blueprints' });
  await repo.updateEntry(id, { content: textToDoc('Des nœuds.'), content_text: 'Des nœuds.' });
  return { repo, ue5, id };
}

async function openMenu(user: ReturnType<typeof renderApp>['user'], item: string) {
  await user.click(await screen.findByRole('button', { name: 'Plus' }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}

describe('history and trash', () => {
  it('shows the states an entry had, and puts one back', async () => {
    const { repo, id } = await notion();
    repo.passTime(VERSION_PAUSE_MS);
    await repo.updateEntry(id, {
      title: 'Blueprints UE5',
      content: textToDoc('Des nœuds reliés.'),
      content_text: 'Des nœuds reliés.',
    });
    const { user } = renderApp(`/fiches/${id}`, repo);
    const title = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Titre' });
    expect(title.value).toBe('Blueprints UE5');

    await openMenu(user, 'Historique des versions');
    let dialog = within(await screen.findByRole('dialog', { name: 'Historique des versions' }));
    const versions = within(await dialog.findByRole('list', { name: 'Versions' }));
    await user.click(versions.getByRole('button', { name: /Avant tes modifications/ }));

    dialog = within(await screen.findByRole('dialog', { name: 'Avant tes modifications' }));
    const preview = within(dialog.getByRole('region', { name: 'Ce que la fiche contenait' }));
    expect(preview.getByText('Blueprints')).toBeTruthy();
    expect(preview.getByText('Des nœuds.')).toBeTruthy();
    await user.click(dialog.getByRole('button', { name: 'Restaurer cette version' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() =>
      expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Titre' }).value).toBe(
        'Blueprints',
      ),
    );
    expect(await screen.findByText('Des nœuds.')).toBeTruthy();
    expect(await repo.getEntry(id)).toMatchObject({ title: 'Blueprints' });

    // The state it had is in the history now.
    await openMenu(user, 'Historique des versions');
    dialog = within(await screen.findByRole('dialog', { name: 'Historique des versions' }));
    const after = within(await dialog.findByRole('list', { name: 'Versions' }));
    expect(after.getAllByRole('button').map((button) => button.textContent)).toEqual([
      expect.stringContaining('Avant une restauration'),
      expect.stringContaining('Avant tes modifications'),
    ]);
  });

  it('says when there is no other version yet', async () => {
    const { repo, id } = await notion();
    const { user } = renderApp(`/fiches/${id}`, repo);
    await openMenu(user, 'Historique des versions');
    const dialog = within(await screen.findByRole('dialog', { name: 'Historique des versions' }));
    expect(await dialog.findByText(/Pas encore d’autre version/)).toBeTruthy();
  });

  it('restores an entry from the trash, or deletes it for good', async () => {
    const { repo, id } = await notion();
    const other = await repo.createEntry({
      typeId: (await repo.getEntry(id))?.type_id ?? '',
      spaceIds: (await repo.getEntry(id))?.space_ids ?? [],
      title: 'Variables',
    });
    await repo.trashEntry(id);
    await repo.trashEntry(other);
    const { user, router } = renderApp('/', repo);

    await user.click(await screen.findByRole('link', { name: 'Corbeille' }));
    const list = within(await screen.findByRole('list', { name: 'Dans la corbeille' }));
    expect(list.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      expect.stringContaining('Variables'),
      expect.stringContaining('Blueprints'),
    ]);
    expect(
      list.getAllByText(/Notion · Mise à la corbeille .* · supprimée dans \d+ jours/),
    ).toHaveLength(2);

    await user.click(list.getByRole('button', { name: 'Restaurer « Blueprints »' }));
    expect(await screen.findByText('« Blueprints » est de retour.')).toBeTruthy();
    await waitFor(() => expect(list.queryByText('Blueprints')).toBeNull());

    await user.click(list.getByRole('button', { name: 'Supprimer définitivement « Variables »' }));
    const confirm = within(
      await screen.findByRole('dialog', { name: 'Supprimer définitivement ?' }),
    );
    await user.click(confirm.getByRole('button', { name: 'Supprimer définitivement' }));
    expect(await screen.findByText('La corbeille est vide.')).toBeTruthy();
    expect(await repo.getEntry(other)).toBeNull();

    await user.click(screen.getByRole('link', { name: 'Ouvrir' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/fiches/${id}`));
    expect(await screen.findByRole('textbox', { name: 'Titre' })).toBeTruthy();
  });

  it('brings an entry back from its own page in the trash', async () => {
    const { repo, id } = await notion();
    await repo.trashEntry(id);
    const { user } = renderApp(`/fiches/${id}`, repo);
    expect(await screen.findByText(/supprimée définitivement le /)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Restaurer la fiche' }));
    expect(await screen.findByRole('textbox', { name: 'Titre' })).toBeTruthy();
    expect((await repo.getEntry(id))?.deleted_at).toBeNull();
  });
});
