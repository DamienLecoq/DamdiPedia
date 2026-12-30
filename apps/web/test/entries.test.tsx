import type { FieldDef } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RepoError, type Repo } from '../src/data/repo';
import { newRepo, renderApp } from './render';

/** Saving waits 600 ms after the last change. */
const SAVE = { timeout: 3000 };

async function accountWithEntry(fields: FieldDef[] = []) {
  const repo = newRepo();
  const guitar = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
  const japanese = await repo.createSpace({ name: 'Japonais', color: 'blue', description: null });
  const type = await repo.createType({ name: 'Morceau', icon: 'music', fields });
  const id = await repo.createEntry({ typeId: type.id, spaceIds: [guitar.id], title: 'Blackbird' });
  return { repo, guitar, japanese, type, id };
}

function entrySpaces() {
  return within(screen.getByRole('group', { name: 'Espaces de la fiche' }));
}

describe('entries', () => {
  it('creates the first type with the first entry, then saves the title as it is typed', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
    const { user, router } = renderApp(`/espaces/${space.id}`, repo);

    expect(await screen.findByText(/Aucune fiche ici pour l’instant/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Nouvelle fiche' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nouvelle fiche' });
    expect(within(dialog).getByText(/Donne un nom à ton premier type/)).toBeTruthy();
    await user.type(within(dialog).getByLabelText('Nom du nouveau type'), 'Morceau');
    await user.click(within(dialog).getByRole('button', { name: 'Créer le type et la fiche' }));

    const title = await screen.findByRole('textbox', { name: 'Titre' });
    await waitFor(() => expect(document.activeElement).toBe(title));
    await user.type(title, 'Blackbird');
    expect(await screen.findByText('Enregistré', {}, SAVE)).toBeTruthy();

    const entryId = router.state.location.pathname.replace('/fiches/', '');
    expect(await repo.getEntry(entryId)).toMatchObject({
      title: 'Blackbird',
      space_ids: [space.id],
    });
    const [type] = (await repo.listTypes()).filter((candidate) => candidate.system_kind === null);
    expect(type?.name).toBe('Morceau');
    // Used in this space, the type is now proposed there.
    expect(await repo.listTypeSpaces()).toEqual([{ type_id: type?.id, space_id: space.id }]);

    await user.click(entrySpaces().getByRole('link', { name: 'Guitare' }));
    expect(await screen.findByRole('link', { name: /Blackbird/ })).toBeTruthy();
  });

  it('proposes first the types used in the space', async () => {
    const { repo, guitar } = await accountWithEntry();
    await repo.createType({ name: 'Kanji', icon: null, fields: [] });
    const { user } = renderApp(`/espaces/${guitar.id}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Nouvelle fiche' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nouvelle fiche' });
    const choices = within(dialog)
      .getAllByRole('button')
      .map((button) => button.textContent);
    expect(choices.indexOf('MorceauTitre et texte')).toBeLessThan(
      choices.indexOf('KanjiTitre et texte'),
    );
    expect(within(dialog).getByText('Proposés ici')).toBeTruthy();
    expect(within(dialog).getByText('Autres types')).toBeTruthy();
    // System types (séance, compétence…) are not offered here.
    expect(within(dialog).queryByText('Séance')).toBeNull();
  });

  it('keeps the title typed just before leaving', async () => {
    const { repo, guitar, id } = await accountWithEntry();
    const { user, router } = renderApp(`/fiches/${id}`, repo);

    const title = await screen.findByRole('textbox', { name: 'Titre' });
    await user.clear(title);
    await user.type(title, 'Yesterday');
    await router.navigate(`/espaces/${guitar.id}`);
    await waitFor(async () => expect((await repo.getEntry(id))?.title).toBe('Yesterday'));
  });

  it('saves each kind of field in its own shape', async () => {
    const { repo, guitar, id } = await accountWithEntry([
      { key: 'tempo', label: 'Tempo', kind: 'number', unit: 'bpm', min: 20, max: 300 },
      { key: 'note', label: 'Note', kind: 'rating20' },
      { key: 'duree', label: 'Durée', kind: 'duration' },
      {
        key: 'niveau',
        label: 'Niveau',
        kind: 'select',
        options: [
          { value: 'facile', label: 'Facile' },
          { value: 'dur', label: 'Dur' },
        ],
      },
      {
        key: 'styles',
        label: 'Styles',
        kind: 'multi_select',
        options: [
          { value: 'folk', label: 'Folk' },
          { value: 'rock', label: 'Rock' },
        ],
      },
      { key: 'appris', label: 'Appris', kind: 'checkbox' },
      { key: 'partition', label: 'Partition', kind: 'url' },
    ]);
    const { user, router } = renderApp(`/fiches/${id}`, repo);

    const tempo = await screen.findByLabelText('Tempo');
    await user.type(tempo, '350');
    expect(screen.getByText('Au plus 300.')).toBeTruthy();
    await user.clear(tempo);
    await user.type(tempo, '92');
    expect(screen.queryByText('Au plus 300.')).toBeNull();

    await user.type(screen.getByLabelText('Note'), '7,5');
    const duration = screen.getByLabelText('Durée');
    await user.type(duration, '1h30');
    await user.tab();
    expect((duration as HTMLInputElement).value).toBe('1 h 30');

    await user.selectOptions(screen.getByLabelText('Niveau'), 'Dur');
    const styles = within(screen.getByRole('group', { name: 'Styles' }));
    await user.click(styles.getByRole('button', { name: 'Folk' }));
    await user.click(styles.getByRole('button', { name: 'Rock' }));
    await user.click(styles.getByRole('button', { name: 'Folk' }));
    expect(styles.getByRole('button', { name: 'Rock' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByLabelText('Appris'));

    const sheet = screen.getByLabelText('Partition');
    await user.type(sheet, 'exemple');
    expect(screen.getByText('Une adresse complète, qui commence par https://')).toBeTruthy();
    await user.clear(sheet);
    await user.type(sheet, 'https://example.org/blackbird');
    expect(screen.getByRole('link', { name: 'Ouvrir le lien' }).getAttribute('href')).toBe(
      'https://example.org/blackbird',
    );

    await waitFor(
      async () =>
        expect((await repo.getEntry(id))?.fields).toEqual({
          tempo: 92,
          note: 7.5,
          duree: 90,
          niveau: 'dur',
          styles: ['rock'],
          appris: true,
          partition: 'https://example.org/blackbird',
        }),
      SAVE,
    );

    // Coming back shows the stored values, written the French way.
    await router.navigate(`/espaces/${guitar.id}`);
    await router.navigate(`/fiches/${id}`);
    expect((await screen.findByLabelText<HTMLInputElement>('Note')).value).toBe('7,5');
    expect(screen.getByLabelText<HTMLInputElement>('Durée').value).toBe('1 h 30');
    expect(screen.getByLabelText<HTMLInputElement>('Appris').checked).toBe(true);
  });

  it('puts an entry in several spaces, and always keeps one', async () => {
    const { repo, guitar, japanese, id } = await accountWithEntry();
    const { user } = renderApp(`/fiches/${id}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Espaces' }));
    const guitarItem = await screen.findByRole('menuitemcheckbox', { name: 'Guitare' });
    expect(guitarItem.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('Une fiche garde au moins un espace.')).toBeTruthy();

    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Japonais' }));
    await waitFor(async () =>
      expect((await repo.getEntry(id))?.space_ids).toEqual([guitar.id, japanese.id]),
    );

    // The menu stays open: with two spaces, either can be taken off.
    await waitFor(() =>
      expect(
        screen.getByRole('menuitemcheckbox', { name: 'Guitare' }).getAttribute('aria-disabled'),
      ).toBeNull(),
    );
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Guitare' }));
    await waitFor(async () => expect((await repo.getEntry(id))?.space_ids).toEqual([japanese.id]));
    await waitFor(() =>
      expect(
        screen.getByRole('menuitemcheckbox', { name: 'Japonais' }).getAttribute('aria-disabled'),
      ).toBe('true'),
    );

    await user.keyboard('{Escape}');
    expect(await entrySpaces().findByRole('link', { name: 'Japonais' })).toBeTruthy();
    expect(entrySpaces().queryByRole('link', { name: 'Guitare' })).toBeNull();
  });

  it('moves an entry to the trash', async () => {
    const { repo, guitar, id } = await accountWithEntry();
    const { user, router } = renderApp(`/fiches/${id}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mettre à la corbeille' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Mettre cette fiche à la corbeille ?',
    });
    await user.click(within(dialog).getByRole('button', { name: 'Mettre à la corbeille' }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/espaces/${guitar.id}`));
    expect(await screen.findByText(/Aucune fiche ici pour l’instant/)).toBeTruthy();
    expect((await repo.getEntry(id))?.deleted_at).not.toBeNull();

    await router.navigate(`/fiches/${id}`);
    expect(
      await screen.findByText(
        /^Cette fiche est dans la corbeille\. Mise à la corbeille .*, elle sera supprimée définitivement le /,
      ),
    ).toBeTruthy();
  });

  it('says when a save fails, and saves again', async () => {
    const { repo, id } = await accountWithEntry();
    let failures = 1;
    const flaky: Repo = {
      ...repo,
      updateEntry: (entryId, patch) => {
        // Not the network (kept on the device instead, step 13): the base refused it.
        if (failures > 0) {
          failures -= 1;
          return Promise.reject(new RepoError('unknown'));
        }
        return repo.updateEntry(entryId, patch);
      },
    };
    const { user } = renderApp(`/fiches/${id}`, flaky);

    const title = await screen.findByRole('textbox', { name: 'Titre' });
    await user.type(title, ' (live)');
    expect(await screen.findByText(/Pas encore enregistré/, {}, SAVE)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Réessayer maintenant' }));
    expect(await screen.findByText('Enregistré')).toBeTruthy();
    expect((await repo.getEntry(id))?.title).toBe('Blackbird (live)');
  });

  it('says so when an entry does not exist', async () => {
    renderApp('/fiches/8d4f8c6e-0a6b-4f0e-9f53-2f1f9c1c0b7e');
    expect(await screen.findByText('Cette fiche n’existe pas, ou plus.')).toBeTruthy();
  });
});
