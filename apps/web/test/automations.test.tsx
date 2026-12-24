import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { newRepo, renderApp } from './render';

const SAVE = { timeout: 3000 };

async function guitar() {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
  const song = await repo.createType({
    name: 'Morceau',
    icon: 'music',
    fields: [
      {
        key: 'statut',
        label: 'Statut',
        kind: 'status',
        options: [
          { value: 'a_apprendre', label: 'À apprendre' },
          { value: 'en_cours', label: 'En cours' },
          { value: 'appris', label: 'Appris' },
        ],
      },
      { key: 'joue', label: 'Je le joue', kind: 'checkbox' },
      { key: 'capo', label: 'Capo', kind: 'number' },
    ],
  });
  const wonderwall = await repo.createEntry({
    typeId: song.id,
    spaceIds: [space.id],
    title: 'Wonderwall',
  });
  return { repo, space, song, wonderwall };
}

describe('automations (spec 8.11, step 7 lot 4)', () => {
  it('shows the app’s rule, and adds, changes and removes rules in Réglages', async () => {
    const { repo, song } = await guitar();
    const { user } = renderApp('/reglages', repo);

    const card = within(await screen.findByRole('region', { name: 'Automatisations' }));
    expect(await card.findByText('Compétence · quand j’y travaille')).toBeTruthy();
    expect(card.getByText('Fournie')).toBeTruthy();
    expect(
      card.getByText('« Niveau » passe à « En cours », s’il vaut « Pas commencé »'),
    ).toBeTruthy();

    await user.click(card.getByRole('button', { name: 'Nouvelle règle' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Nouvelle règle' }));
    await user.selectOptions(dialog.getByLabelText('Sur les fiches'), song.id);
    expect(
      dialog.getByText(
        'Une séance ou un entraînement la cite, ou tu coches une de ses choses à savoir.',
      ),
    ).toBeTruthy();
    await user.selectOptions(
      dialog.getByLabelText('Quand'),
      dialog.getByRole('option', { name: '« Statut » devient « Appris »' }),
    );
    // The field watched is not one it can change.
    expect(dialog.queryByRole('option', { name: '« Statut » passe à « En cours »' })).toBeNull();
    await user.selectOptions(
      dialog.getByLabelText('Alors'),
      dialog.getByRole('option', { name: '« Je le joue » passe à « Coché »' }),
    );
    await user.selectOptions(
      dialog.getByLabelText('Seulement si « Je le joue » vaut'),
      dialog.getByRole('option', { name: 'Pas coché' }),
    );
    await user.click(dialog.getByRole('button', { name: 'Enregistrer' }));

    expect(await card.findByText('Morceau · quand « Statut » devient « Appris »')).toBeTruthy();
    expect(
      card.getByText('« Je le joue » passe à « Coché », s’il vaut « Pas coché »'),
    ).toBeTruthy();
    expect(await repo.listAutomations()).toMatchObject([
      {
        type_id: song.id,
        trigger: 'field_set',
        when_field: 'statut',
        when_value: 'appris',
        field: 'joue',
        value: true,
        only_from: [false],
      },
    ]);

    // Changing the app's rule keeps it under its key; removing it hides it.
    await user.click(
      card.getByRole('button', {
        name: 'Actions pour la règle « Compétence · quand j’y travaille »',
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Modifier' }));
    const edit = within(await screen.findByRole('dialog', { name: 'Modifier la règle' }));
    await user.selectOptions(
      edit.getByLabelText('Alors'),
      edit.getByRole('option', { name: '« Niveau » passe à « Découverte »' }),
    );
    await user.click(edit.getByRole('button', { name: 'Enregistrer' }));
    expect(await card.findByText('« Niveau » passe à « Découverte »')).toBeTruthy();
    expect((await repo.listAutomations()).find((rule) => rule.builtin)).toMatchObject({
      value: 1,
      only_from: null,
    });

    await user.click(
      card.getByRole('button', {
        name: 'Actions pour la règle « Compétence · quand j’y travaille »',
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Retirer' }));
    await waitFor(() => expect(card.queryByText('Compétence · quand j’y travaille')).toBeNull());
    expect(card.getByText('Morceau · quand « Statut » devient « Appris »')).toBeTruthy();
  });

  it('shows on the open entry what a rule changed, and keeps it at the next change', async () => {
    const { repo, song, wonderwall } = await guitar();
    await repo.saveAutomation({
      id: null,
      builtin: null,
      draft: {
        type_id: song.id,
        trigger: 'field_set',
        when_field: 'statut',
        when_value: 'appris',
        field: 'joue',
        value: true,
        only_from: null,
      },
    });
    const { user } = renderApp(`/fiches/${wonderwall}`, repo);

    const played = await screen.findByLabelText('Je le joue');
    expect((played as HTMLInputElement).checked).toBe(false);
    await user.selectOptions(screen.getByLabelText('Statut'), 'Appris');
    await waitFor(() => expect((played as HTMLInputElement).checked).toBe(true), SAVE);

    await user.type(screen.getByLabelText('Capo'), '2');
    await waitFor(
      async () =>
        expect((await repo.getEntry(wonderwall))?.fields).toEqual({
          statut: 'appris',
          joue: true,
          capo: 2,
        }),
      SAVE,
    );
  });

  it('takes a skill to « En cours » when one of its things to know is checked', async () => {
    const { repo, space } = await guitar();
    const skill = await repo.createSkill({ spaceId: space.id, title: 'Changements d’accords' });
    await repo.addSkillItem(skill, 'Em7 → G');
    const { user } = renderApp(`/fiches/${skill}`, repo);

    const level = await screen.findByRole('region', { name: 'Niveau' });
    expect(within(level).getByRole('radio', { name: 'Pas commencé' })).toHaveProperty(
      'checked',
      true,
    );
    await user.click(await screen.findByLabelText('Em7 → G'));
    expect(
      await within(level).findByRole('radio', { name: 'En cours', checked: true }, SAVE),
    ).toBeTruthy();
    expect((await repo.getEntry(skill))?.fields.level).toBe(2);
  });
});
