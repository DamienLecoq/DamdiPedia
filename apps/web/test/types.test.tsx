import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Repo } from '../src/data/repo';
import { newRepo, renderApp } from './render';

async function userTypes(repo: Repo) {
  return (await repo.listTypes()).filter((type) => type.system_kind === null);
}

function addFieldForm() {
  return within(screen.getByRole('group', { name: 'Ajouter un champ' }));
}

/** The card of a field in the type editor, found by its delete button. */
function fieldCard(label: string) {
  const card = screen
    .getByRole('button', { name: `Supprimer le champ « ${label} »` })
    .closest('li');
  if (!card) throw new Error(`No card for ${label}`);
  return within(card);
}

describe('types', () => {
  it('creates a type, gives it fields and saves it', async () => {
    const { user, repo } = renderApp('/reglages/types');

    expect(await screen.findByText(/Aucun type pour l’instant/)).toBeTruthy();
    // System types (séance, compétence…) are not listed.
    expect(screen.queryByText('Séance')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Nouveau type' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nouveau type de fiche' });
    await user.type(within(dialog).getByLabelText('Nom du type'), 'Jeu');
    await user.click(within(dialog).getByRole('button', { name: 'Créer le type' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Jeu' })).toBeTruthy();
    expect(screen.getByText('Aucun champ pour l’instant.')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'Manette' }));

    async function addField(label: string, kind: string) {
      await user.type(addFieldForm().getByLabelText('Nom du champ'), label);
      await user.selectOptions(addFieldForm().getByLabelText('Genre'), kind);
      await user.click(addFieldForm().getByRole('button', { name: 'Ajouter' }));
    }
    await addField('Plateforme', 'Choix unique');
    await addField('Note', 'Note sur 20');
    await addField('Temps de jeu', 'Durée');

    const platform = fieldCard('Plateforme');
    await user.type(platform.getByLabelText('Nouveau choix'), 'PC{Enter}');
    await user.type(platform.getByLabelText('Nouveau choix'), 'Switch');
    await user.click(platform.getByRole('button', { name: 'Ajouter le choix' }));
    await user.click(platform.getByLabelText('À remplir dans chaque fiche'));
    await user.click(screen.getByRole('button', { name: 'Monter « Temps de jeu »' }));

    expect(screen.getByText('Modifications non enregistrées.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Type enregistré.')).toBeTruthy();

    const [type] = await userTypes(repo);
    expect(type).toMatchObject({ name: 'Jeu', icon: 'gamepad-2' });
    expect(type?.fields).toEqual([
      {
        key: 'plateforme',
        label: 'Plateforme',
        kind: 'select',
        options: [
          { value: 'pc', label: 'PC' },
          { value: 'switch', label: 'Switch' },
        ],
        required: true,
      },
      { key: 'temps_de_jeu', label: 'Temps de jeu', kind: 'duration' },
      { key: 'note', label: 'Note', kind: 'rating20' },
    ]);
    expect(screen.getByRole('button', { name: 'Enregistrer' }).hasAttribute('disabled')).toBe(true);
  });

  it('shows what keeps a type from being saved', async () => {
    const repo = newRepo();
    const type = await repo.createType({ name: 'Morceau', icon: 'music', fields: [] });
    const { user } = renderApp(`/reglages/types/${type.id}`, repo);
    const save = () => screen.getByRole('button', { name: 'Enregistrer' });

    await user.clear(await screen.findByLabelText('Nom du type'));
    expect(screen.getByText('Le type a besoin d’un nom.')).toBeTruthy();
    expect(save().hasAttribute('disabled')).toBe(true);
    await user.type(screen.getByLabelText('Nom du type'), 'Morceau');
    expect(save().hasAttribute('disabled')).toBe(true);

    await user.type(addFieldForm().getByLabelText('Nom du champ'), 'Tempo');
    await user.selectOptions(addFieldForm().getByLabelText('Genre'), 'Nombre');
    await user.click(addFieldForm().getByRole('button', { name: 'Ajouter' }));
    const tempo = fieldCard('Tempo');
    await user.type(tempo.getByLabelText('Minimum'), '300');
    await user.type(tempo.getByLabelText('Maximum'), '20');
    expect(tempo.getByText('Le minimum dépasse le maximum.')).toBeTruthy();
    expect(save().hasAttribute('disabled')).toBe(true);
    await user.clear(tempo.getByLabelText('Maximum'));
    await user.type(tempo.getByLabelText('Maximum'), '320');
    expect(save().hasAttribute('disabled')).toBe(false);

    await user.type(addFieldForm().getByLabelText('Nom du champ'), 'Niveau');
    await user.selectOptions(addFieldForm().getByLabelText('Genre'), 'Choix unique');
    await user.click(addFieldForm().getByRole('button', { name: 'Ajouter' }));
    const level = fieldCard('Niveau');
    await user.type(level.getByLabelText('Nouveau choix'), 'Facile{Enter}');
    await user.type(level.getByLabelText('Nouveau choix'), 'facile{Enter}');
    expect(level.getByText('Deux choix portent le même nom.')).toBeTruthy();
    expect(save().hasAttribute('disabled')).toBe(true);
    await user.click(level.getByRole('button', { name: 'Retirer le choix « facile »' }));
    expect(save().hasAttribute('disabled')).toBe(false);

    await user.clear(tempo.getByLabelText('Nom du champ'));
    expect(screen.getByText('Chaque champ a besoin d’un nom.')).toBeTruthy();
    expect(save().hasAttribute('disabled')).toBe(true);
  });

  it('asks before leaving with unsaved changes', async () => {
    const repo = newRepo();
    const type = await repo.createType({ name: 'Morceau', icon: 'music', fields: [] });
    const { user, router } = renderApp(`/reglages/types/${type.id}`, repo);

    const name = await screen.findByLabelText('Nom du type');
    await user.type(name, 's');
    await user.click(screen.getByRole('link', { name: 'Types de fiches' }));
    let dialog = await screen.findByRole('dialog', { name: 'Quitter sans enregistrer ?' });
    await user.click(within(dialog).getByRole('button', { name: 'Rester' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(router.state.location.pathname).toBe(`/reglages/types/${type.id}`);
    expect(screen.getByLabelText<HTMLInputElement>('Nom du type').value).toBe('Morceaus');

    await user.click(screen.getByRole('link', { name: 'Types de fiches' }));
    dialog = await screen.findByRole('dialog', { name: 'Quitter sans enregistrer ?' });
    await user.click(within(dialog).getByRole('button', { name: 'Quitter' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/reglages/types'));
    expect(await screen.findByRole('link', { name: /Morceau/ })).toBeTruthy();
    expect((await userTypes(repo))[0]?.name).toBe('Morceau');
  });

  it('renames a field without losing its values', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
    const type = await repo.createType({
      name: 'Morceau',
      icon: 'music',
      fields: [{ key: 'capo', label: 'Capo', kind: 'number' }],
    });
    const id = await repo.createEntry({
      typeId: type.id,
      spaceIds: [space.id],
      title: 'Wonderwall',
    });
    await repo.updateEntry(id, { fields: { capo: 2 } });
    const { user, router } = renderApp(`/reglages/types/${type.id}`, repo);

    const label = await screen.findByDisplayValue('Capo');
    await user.clear(label);
    await user.type(label, 'Capodastre');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Type enregistré.')).toBeTruthy();
    expect((await userTypes(repo))[0]?.fields).toEqual([
      { key: 'capo', label: 'Capodastre', kind: 'number' },
    ]);

    await router.navigate(`/fiches/${id}`);
    expect((await screen.findByLabelText<HTMLInputElement>('Capodastre')).value).toBe('2');
  });

  it('deletes a type only when no entry uses it', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
    const used = await repo.createType({ name: 'Morceau', icon: 'music', fields: [] });
    const unused = await repo.createType({ name: 'Accord', icon: null, fields: [] });
    await repo.createEntry({ typeId: used.id, spaceIds: [space.id], title: 'Blackbird' });
    const { user, router } = renderApp(`/reglages/types/${used.id}`, repo);

    async function deleteShownType(name: string) {
      await user.click(await screen.findByRole('button', { name: 'Plus' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Supprimer le type' }));
      const dialog = await screen.findByRole('dialog', { name: `Supprimer le type « ${name} » ?` });
      await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }));
      return dialog;
    }

    const dialog = await deleteShownType('Morceau');
    expect(
      await within(dialog).findByText('Des fiches utilisent encore ce type (corbeille comprise).'),
    ).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await router.navigate(`/reglages/types/${unused.id}`);
    await screen.findByRole('heading', { level: 1, name: 'Accord' });
    await deleteShownType('Accord');
    await waitFor(() => expect(router.state.location.pathname).toBe('/reglages/types'));
    expect((await userTypes(repo)).map((type) => type.name)).toEqual(['Morceau']);
    await waitFor(() => expect(screen.queryByRole('link', { name: /Accord/ })).toBeNull());
  });
});
