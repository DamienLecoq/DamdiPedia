import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { newRepo, renderApp } from './render';

function sidebar() {
  return within(screen.getByRole('navigation', { name: 'Navigation principale' }));
}

describe('spaces', () => {
  it('creates a space from the sidebar and opens it', async () => {
    const { user, repo } = renderApp('/');
    expect(await sidebar().findByText('Aucun espace pour l’instant.')).toBeTruthy();

    await user.click(sidebar().getByRole('button', { name: 'Nouvel espace' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nouvel espace' });
    await user.type(within(dialog).getByLabelText('Nom'), 'Guitare');
    await user.type(within(dialog).getByLabelText(/Une phrase de contexte/), 'Folk, au médiator');
    await user.click(within(dialog).getByRole('radio', { name: 'Bleu' }));
    await user.click(within(dialog).getByRole('button', { name: 'Commencer vide' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Guitare' })).toBeTruthy();
    expect(screen.getByText('Folk, au médiator')).toBeTruthy();
    expect(sidebar().getByRole('link', { name: 'Guitare' })).toBeTruthy();
    const [space] = await repo.listSpaces();
    expect(space).toMatchObject({
      name: 'Guitare',
      color: 'blue',
      description: 'Folk, au médiator',
    });
  });

  it('gives each new space a colour not used yet', async () => {
    const repo = newRepo();
    await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
    const { user } = renderApp('/', repo);

    await user.click(await sidebar().findByRole('button', { name: 'Nouvel espace' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('radio', { name: 'Orange' }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  it('renames, archives and brings back a space', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Japonnais', color: 'pink', description: null });
    const { user } = renderApp(`/espaces/${space.id}/reglages`, repo);

    const name = await screen.findByLabelText('Nom');
    await user.clear(name);
    await user.type(name, 'Japonais');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await sidebar().findByRole('link', { name: 'Japonais' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Archiver l’espace' }));
    await waitFor(() => expect(sidebar().queryByRole('link', { name: 'Japonais' })).toBeNull());
    expect((await repo.listSpaces())[0]?.archived_at).not.toBeNull();

    await user.click(await screen.findByRole('button', { name: 'Désarchiver l’espace' }));
    expect(await sidebar().findByRole('link', { name: 'Japonais' })).toBeTruthy();
  });

  it('opens a type of fiche from its settings, and comes back to them', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Cuisine', color: 'green', description: null });
    const recipe = await repo.createType({
      name: 'Recette',
      icon: null,
      fields: [{ key: 'portions', label: 'Portions', kind: 'number' }],
    });
    const { user, router } = renderApp(`/espaces/${space.id}/reglages`, repo);

    await user.click(await screen.findByRole('link', { name: 'Modifier le type « Recette »' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/reglages/types/${recipe.id}`),
    );
    const contents = await screen.findByRole('region', { name: 'Ce que contient une fiche' });
    expect(within(contents).getByDisplayValue('Portions')).toBeTruthy();

    await user.click(screen.getByRole('link', { name: 'Réglages de Cuisine' }));
    expect(await screen.findByRole('heading', { name: 'Types proposés ici' })).toBeTruthy();
    // Opening the type did not check it for this space.
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Recette' }).checked).toBe(false);
  });

  it('refuses to delete the only space of an entry, and deletes an empty one', async () => {
    const repo = newRepo();
    const kept = await repo.createSpace({ name: 'UE5', color: 'violet', description: null });
    const empty = await repo.createSpace({ name: 'Brouillon', color: 'slate', description: null });
    const type = await repo.createType({ name: 'Note', icon: null, fields: [] });
    await repo.createEntry({ typeId: type.id, spaceIds: [kept.id], title: 'Timelines' });

    const { user, router } = renderApp(`/espaces/${kept.id}/reglages`, repo);
    await user.click(await screen.findByRole('button', { name: 'Supprimer l’espace' }));
    let dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }));
    expect(await within(dialog).findByText(/Des fiches n’ont que cet espace/)).toBeTruthy();
    expect(await repo.listSpaces()).toHaveLength(2);
    await user.click(within(dialog).getByRole('button', { name: 'Annuler' }));

    await router.navigate(`/espaces/${empty.id}/reglages`);
    await screen.findByText('Retour à Brouillon');
    await user.click(screen.getByRole('button', { name: 'Supprimer l’espace' }));
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect((await repo.listSpaces()).map((space) => space.name)).toEqual(['UE5']);
  });

  it('keeps the ids of the settings page and of the new space dialog apart', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
    const { user } = renderApp(`/espaces/${space.id}/reglages`, repo);

    await screen.findByLabelText('Nom');
    await user.click(sidebar().getByRole('button', { name: 'Nouvel espace' }));
    await screen.findByRole('dialog', { name: 'Nouvel espace' });
    const ids = [...document.querySelectorAll('[id]')].map((element) => element.id);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });

  it('says so when a space does not exist', async () => {
    renderApp('/espaces/8d4f8c6e-0a6b-4f0e-9f53-2f1f9c1c0b7e');
    expect(await screen.findByText('Cet espace n’existe pas, ou plus.')).toBeTruthy();
  });
});
