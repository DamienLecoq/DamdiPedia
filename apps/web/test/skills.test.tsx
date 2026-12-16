import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { newRepo, renderApp } from './render';

const SAVE = { timeout: 3000 };

async function japanese() {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Japonais', color: 'pink', description: null });
  return { repo, space };
}

function panel() {
  return screen.getByRole('complementary', { name: /Hiragana|Compétence/ });
}

describe('skills of a space', () => {
  it('creates a skill, which opens in its panel beside the list', async () => {
    const { repo, space } = await japanese();
    const { user, router } = renderApp(`/espaces/${space.id}`, repo);

    expect(await screen.findByText('Aucune compétence ici pour l’instant.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Nouvelle compétence' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nouvelle compétence' });
    await user.type(within(dialog).getByLabelText('Nom'), 'Hiragana');
    await user.click(within(dialog).getByRole('button', { name: 'Créer' }));

    expect(await screen.findByRole('complementary', { name: 'Hiragana' })).toBeTruthy();
    const [skill] = await repo.listSkills();
    expect(router.state.location.search).toBe(`?competence=${skill?.id}`);
    expect(skill).toMatchObject({ title: 'Hiragana', level: 0, space_ids: [space.id] });
    // The list shows it, open, and a skill is not an entry of the views.
    expect(
      screen.getByRole('link', { name: /Hiragana.*Pas commencé/, current: true }),
    ).toBeTruthy();
    expect(within(panel()).getByText('Aucune chose à savoir')).toBeTruthy();

    // Échap closes the panel.
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    expect(router.state.location.search).toBe('');
  });

  it('adds things to know, checks, renames, orders and removes them', async () => {
    const { repo, space } = await japanese();
    const skill = await repo.createSkill({ spaceId: space.id, title: 'Hiragana' });
    const { user } = renderApp(`/espaces/${space.id}?competence=${skill}`, repo);

    const box = await screen.findByRole('complementary', { name: 'Hiragana' });
    expect(
      within(box).getByRole('button', { name: 'Choses à savoir', expanded: true }),
    ).toBeTruthy();
    const field = await within(box).findByLabelText('Ajouter une chose à savoir');
    for (const label of ['Présentation', 'あ', 'い']) {
      await user.type(field, `${label}{Enter}`);
      expect(await within(box).findByLabelText(label)).toBeTruthy();
    }
    expect((field as HTMLInputElement).value).toBe('');

    await user.click(within(box).getByLabelText('Présentation'));
    await waitFor(async () =>
      expect((await repo.listSkillItems(skill)).filter((item) => item.done)).toHaveLength(1),
    );
    expect(await within(box).findByText('1 sur 3 choses à savoir')).toBeTruthy();
    expect(within(box).getByRole('img', { name: '1 cochée sur 3' })).toBeTruthy();

    await user.click(within(box).getByRole('button', { name: 'Actions pour « い »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Monter' }));
    await waitFor(async () =>
      expect((await repo.listSkillItems(skill)).map((item) => item.label)).toEqual([
        'Présentation',
        'い',
        'あ',
      ]),
    );

    await user.click(within(box).getByRole('button', { name: 'Actions pour « あ »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Renommer' }));
    const rename = await within(box).findByLabelText('Nouveau nom de « あ »');
    await user.clear(rename);
    await user.type(rename, 'あ (a){Enter}');
    expect(await within(box).findByLabelText('あ (a)')).toBeTruthy();

    await user.click(within(box).getByRole('button', { name: 'Actions pour « い »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Supprimer' }));
    await waitFor(async () =>
      expect((await repo.listSkillItems(skill)).map((item) => item.label)).toEqual([
        'Présentation',
        'あ (a)',
      ]),
    );
  });

  it('keeps the level chosen, and suggests one from the things checked', async () => {
    const { repo, space } = await japanese();
    const skill = await repo.createSkill({ spaceId: space.id, title: 'Hiragana' });
    const first = await repo.addSkillItem(skill, 'あ');
    await repo.addSkillItem(skill, 'い');
    await repo.updateSkillItem(first.id, { done: true });
    const { user } = renderApp(`/espaces/${space.id}?competence=${skill}`, repo);

    const box = await screen.findByRole('complementary', { name: 'Hiragana' });
    await user.click(within(box).getByRole('button', { name: 'Niveau' }));
    // One section open at a time.
    expect(
      within(box).getByRole('button', { name: 'Choses à savoir', expanded: false }),
    ).toBeTruthy();
    expect(within(box).getByRole('radio', { name: 'Pas commencé' })).toHaveProperty(
      'checked',
      true,
    );
    expect(within(box).getByText('Suggestion de l’app : En cours (1 sur 2 cochées).')).toBeTruthy();

    await user.click(within(box).getByRole('button', { name: 'Choisir « En cours »' }));
    await waitFor(async () => expect((await repo.listSkills())[0]?.level).toBe(2), SAVE);
    expect(await within(box).findByRole('radio', { name: 'En cours', checked: true })).toBeTruthy();
    // The suggestion is the level chosen: it is not shown any more.
    expect(within(box).queryByText(/Suggestion de l’app/)).toBeNull();

    await user.click(within(box).getByRole('radio', { name: 'Maîtrisé' }));
    await waitFor(async () => expect((await repo.listSkills())[0]?.level).toBe(4));
    expect(
      await within(box).findByText('Suggestion de l’app : En cours (1 sur 2 cochées).'),
    ).toBeTruthy();
  });

  it('shows the things to know and the level on the page of the skill', async () => {
    const { repo, space } = await japanese();
    const skill = await repo.createSkill({ spaceId: space.id, title: 'Kanji' });
    await repo.addSkillItem(skill, 'Les deux lectures');
    const { user } = renderApp(`/fiches/${skill}`, repo);

    const items = await screen.findByRole('region', { name: 'Choses à savoir' });
    expect(await within(items).findByLabelText('Les deux lectures')).toBeTruthy();
    const level = screen.getByRole('region', { name: 'Niveau' });
    await user.click(within(level).getByRole('radio', { name: 'Découverte' }));
    await waitFor(
      async () => expect((await repo.getEntry(skill))?.fields).toMatchObject({ level: 1 }),
      SAVE,
    );
  });

  it('shows the levels in the AI profile, as the AI reads them', async () => {
    const { repo, space } = await japanese();
    const skill = await repo.createSkill({ spaceId: space.id, title: 'Hiragana' });
    await repo.setSkillLevel(skill, 1, '2026-12-16');
    renderApp('/reglages', repo);

    expect(
      await screen.findByText(/Niveaux, par espace :\s*- Japonais : Hiragana \(découverte\)/),
    ).toBeTruthy();
  });
});
