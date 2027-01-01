import { cleanup, screen, waitFor, within } from '@testing-library/react';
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

    expect(await screen.findByRole('heading', { name: 'Compétences' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Nouvelle compétence' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nouvelle compétence' });
    await user.type(within(dialog).getByLabelText('Nom'), 'Hiragana');
    await user.click(within(dialog).getByRole('button', { name: 'Créer' }));

    expect(await screen.findByRole('complementary', { name: 'Hiragana' })).toBeTruthy();
    const [skill] = await repo.listSkills();
    expect(router.state.location.search).toBe(`?competence=${skill?.id}`);
    expect(skill).toMatchObject({ title: 'Hiragana', level: 0, space_ids: [space.id] });
    // The path shows it, open.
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
    // A thing to know checked started it: the app's automation took it to « En cours ».
    expect(within(box).getByRole('radio', { name: 'En cours' })).toHaveProperty('checked', true);
    expect(within(box).queryByText(/Suggestion de l’app/)).toBeNull();

    await user.click(within(box).getByRole('radio', { name: 'Pas commencé' }));
    await waitFor(async () => expect((await repo.listSkills())[0]?.level).toBe(0), SAVE);
    expect(
      await within(box).findByText('Suggestion de l’app : En cours (1 sur 2 cochées).'),
    ).toBeTruthy();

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
    await repo.updateEntry(skill, { fields: { level: 1, level_set_at: '2026-12-16' } });
    renderApp('/reglages', repo);

    expect(
      await screen.findByText(/Niveaux, par espace :\s*- Japonais : Hiragana \(découverte\)/),
    ).toBeTruthy();
  });
});

describe('the path, the tree and the goals of a space', () => {
  it('shows the path in the order of the prerequisites, with « Tu en es là »', async () => {
    const { repo, space } = await japanese();
    const kana = await repo.createSkill({ spaceId: space.id, title: 'Kana' });
    const hiragana = await repo.createSkill({ spaceId: space.id, title: 'Hiragana' });
    const bases = await repo.createSkill({ spaceId: space.id, title: 'Bases' });
    await repo.linkEntries(hiragana, kana, 'part_of');
    await repo.linkEntries(bases, kana, 'prerequisite_of');
    await repo.updateEntry(hiragana, { fields: { level: 2, level_set_at: '2026-12-16' } });
    renderApp(`/espaces/${space.id}`, repo);

    const path = await screen.findByRole('list', { name: 'Chemin des compétences' });
    // Bases comes first, then the frame of the unit Kana, with Hiragana inside.
    expect([...path.children].map((step) => step.firstElementChild?.textContent)).toEqual([
      'Bases',
      'Unité 1 · Kana',
    ]);
    const unit = within(path).getByRole('list', { name: 'Unité 1 · Kana' });
    expect(
      within(unit)
        .getAllByRole('listitem')
        .map((step) => step.textContent),
    ).toEqual(['Tu en es làHiragana']);
    expect(within(path).getByRole('link', { name: 'Hiragana, En cours' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chemin', pressed: true })).toBeTruthy();
  });

  it('links a skill from its panel, and the path follows', async () => {
    const { repo, space } = await japanese();
    const katakana = await repo.createSkill({ spaceId: space.id, title: 'Katakana' });
    const hiragana = await repo.createSkill({ spaceId: space.id, title: 'Hiragana' });
    const { user } = renderApp(`/espaces/${space.id}?competence=${katakana}`, repo);

    const box = await screen.findByRole('complementary', { name: 'Katakana' });
    await user.click(within(box).getByRole('button', { name: 'Liens' }));
    expect(await within(box).findByText('Aucun lien pour l’instant.')).toBeTruthy();
    await user.selectOptions(within(box).getByLabelText('Laquelle ?'), 'Hiragana');
    await user.click(within(box).getByRole('button', { name: 'Relier' }));

    expect(await within(box).findByText('Demande d’abord')).toBeTruthy();
    expect(within(box).getByRole('link', { name: 'Hiragana' })).toBeTruthy();
    const path = screen.getByRole('list', { name: 'Chemin des compétences' });
    await waitFor(() =>
      expect(
        within(path)
          .getAllByRole('link')
          .map((node) => node.getAttribute('aria-label')),
      ).toEqual(['Hiragana, Pas commencé', 'Katakana, Pas commencé']),
    );

    // A loop is refused, in words.
    await user.selectOptions(within(box).getByLabelText('Cette compétence…'), 'unlocks');
    expect(within(box).getByText('Rien à relier pour l’instant.')).toBeTruthy();
    expect((await repo.listSkillLinks()).map((one) => [one.from_id, one.to_id])).toEqual([
      [hiragana, katakana],
    ]);

    await user.click(
      within(box).getByRole('button', { name: 'Retirer le lien avec « Hiragana »' }),
    );
    await waitFor(async () => expect(await repo.listSkillLinks()).toEqual([]));
  });

  it('shows the tree, with a skill of another space linked to one of this space', async () => {
    const { repo, space } = await japanese();
    const ue5 = await repo.createSpace({ name: 'UE5', color: 'blue', description: null });
    const design = await repo.createSkill({ spaceId: space.id, title: 'Game design' });
    const blueprints = await repo.createSkill({ spaceId: ue5.id, title: 'Blueprints' });
    await repo.linkEntries(design, blueprints, 'prerequisite_of');
    renderApp(`/espaces/${space.id}`, repo);

    // A skill shared with another space: the tree is shown first.
    expect(await screen.findByRole('button', { name: 'Arbre', pressed: true })).toBeTruthy();
    const tree = await screen.findByRole('group', { name: 'Arbre des compétences' });
    // jsdom measures nothing: React Flow keeps its nodes hidden there, without accessible names.
    await waitFor(() =>
      expect(
        within(tree)
          .getAllByRole('link', { hidden: true })
          // Not the « React Flow » credit.
          .filter((node) => node.getAttribute('href')?.startsWith('/'))
          .map((node) => [node.getAttribute('aria-label'), node.getAttribute('href')]),
      ).toEqual([
        ['Game design, Pas commencé', `/espaces/${space.id}?competence=${design}`],
        ['Blueprints, Pas commencé, dans UE5', `/espaces/${ue5.id}?competence=${blueprints}`],
      ]),
    ); // React Flow lets no click through to a node that cannot be selected nor moved, unless told.
    const nodes = tree.querySelectorAll<HTMLElement>('.react-flow__node');
    expect(nodes).toHaveLength(2);
    for (const node of nodes) {
      expect(node.style.pointerEvents).toBe('all');
    }
  });

  it('creates a goal from the menu of its space, which then shows it in a line', async () => {
    const { repo, space } = await japanese();
    const { user, router } = renderApp(`/espaces/${space.id}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Nouvel objectif' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nouvel objectif' });
    await user.type(within(dialog).getByLabelText('Nom'), 'Lire un manga');
    await user.click(within(dialog).getByRole('button', { name: 'Créer' }));

    const [goal] = await waitFor(async () => {
      const goals = await repo.listGoals();
      expect(goals).toHaveLength(1);
      return goals;
    });
    expect(goal).toMatchObject({ title: 'Lire un manga', status: 'open', target_date: null });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/fiches/${goal?.id}`));

    await repo.updateEntry(goal?.id ?? '', {
      fields: { status: 'open', target_date: '2027-03-01' },
    });
    await router.navigate(`/espaces/${space.id}`);
    // Alone, it is a link to its page, with nothing to unfold.
    const goals = within(await screen.findByRole('region', { name: 'Objectifs' }));
    const link = await goals.findByRole('link', { name: 'Lire un mangaPour le 1er mars 2027' });
    expect(link.getAttribute('href')).toBe(`/fiches/${goal?.id}`);
    expect(goals.queryByRole('button')).toBeNull();
  });

  it('puts the entries last, under the way to follow skills (plan, line 56)', async () => {
    const { repo, space } = await japanese();
    renderApp(`/espaces/${space.id}`, repo);

    const track = await screen.findByRole('region', { name: 'Compétences' });
    const entries = screen.getByRole('region', { name: 'Fiches' });
    expect(track.compareDocumentPosition(entries) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps the entries and the sessions in view once the space follows skills', async () => {
    const { repo, space } = await japanese();
    await repo.createSkill({ spaceId: space.id, title: 'Hiragana' });
    const capture = await repo.createCapture('Lu les hiragana de la ligne K.');
    await repo.fileCaptureAsSession(capture.id, { spaceId: space.id, date: '2026-12-01' });
    const { user } = renderApp(`/espaces/${space.id}`, repo);

    expect(await screen.findByRole('list', { name: 'Chemin des compétences' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Nouvelle compétence' })).toBeTruthy();
    const recent = await screen.findByRole('region', { name: 'Dernières séances' });
    expect(within(recent).getByRole('link', { name: /ligne K/ })).toBeTruthy();
    expect(within(recent).getByRole('link', { name: 'Voir dans le Journal' })).toHaveProperty(
      'href',
      expect.stringContaining(`/journal?espace=${space.id}`),
    );
    const entries = screen.getByRole('region', { name: 'Fiches' });
    expect(within(entries).getByRole('button', { name: 'Nouvelle fiche' })).toBeTruthy();
    await user.click(within(entries).getByRole('button', { name: 'Nouvelle fiche' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('suggests a level for a unit from the things checked in its parts', async () => {
    const { repo, space } = await japanese();
    const kana = await repo.createSkill({ spaceId: space.id, title: 'Kana' });
    const hiragana = await repo.createSkill({ spaceId: space.id, title: 'Hiragana' });
    const katakana = await repo.createSkill({ spaceId: space.id, title: 'Katakana' });
    await repo.linkEntries(hiragana, kana, 'part_of');
    await repo.linkEntries(katakana, kana, 'part_of');
    const first = await repo.addSkillItem(hiragana, 'あ');
    await repo.addSkillItem(hiragana, 'い');
    await repo.addSkillItem(katakana, 'ア');
    await repo.updateSkillItem(first.id, { done: true });
    const { user } = renderApp(`/espaces/${space.id}?competence=${kana}`, repo);

    const box = await screen.findByRole('complementary', { name: 'Kana' });
    expect(await within(box).findByText('1 sur 3 choses à savoir, avec ses parties')).toBeTruthy();
    await user.click(within(box).getByRole('button', { name: 'Niveau' }));
    expect(
      within(box).getByText('Suggestion de l’app : En cours (1 sur 3 cochées, avec ses parties).'),
    ).toBeTruthy();
    // The level stays the one chosen until the suggestion is taken.
    expect(within(box).getByRole('radio', { name: 'Pas commencé', checked: true })).toBeTruthy();
    await user.click(within(box).getByRole('button', { name: 'Choisir « En cours »' }));
    await waitFor(async () =>
      expect((await repo.listSkills()).find((one) => one.id === kana)?.level).toBe(2),
    );
    // The banner of the unit shows how far its parts are.
    const path = screen.getByRole('list', { name: 'Chemin des compétences' });
    expect(within(path).getAllByRole('img', { name: '1 cochée sur 3' })).toHaveLength(1);
  });

  it('opens the head of a unit from the path', async () => {
    const { repo, space } = await japanese();
    const kana = await repo.createSkill({ spaceId: space.id, title: 'Kana' });
    const hiragana = await repo.createSkill({ spaceId: space.id, title: 'Hiragana' });
    await repo.linkEntries(hiragana, kana, 'part_of');
    const { user, router } = renderApp(`/espaces/${space.id}`, repo);

    await user.click(await screen.findByRole('link', { name: 'Unité 1 · Kana' }));
    expect(await screen.findByRole('complementary', { name: 'Kana' })).toBeTruthy();
    expect(router.state.location.search).toBe(`?competence=${kana}`);
  });

  it('shows short things to know as a grid, a cell checked with a click', async () => {
    const { repo, space } = await japanese();
    const skill = await repo.createSkill({ spaceId: space.id, title: 'Katakana' });
    for (const kana of ['ア', 'イ', 'ウ', 'エ', 'オ']) await repo.addSkillItem(skill, kana);
    const { user } = renderApp(`/fiches/${skill}`, repo);

    const items = within(await screen.findByRole('region', { name: 'Choses à savoir' }));
    expect(await items.findByRole('button', { name: 'Grille', pressed: true })).toBeTruthy();
    await user.click(items.getByRole('button', { name: 'ウ', pressed: false }));
    expect(await items.findByRole('button', { name: 'ウ', pressed: true })).toBeTruthy();
    await waitFor(async () =>
      expect(
        (await repo.listSkillItems(skill)).filter((item) => item.done).map((item) => item.label),
      ).toEqual(['ウ']),
    );

    await user.click(items.getByRole('button', { name: 'Liste' }));
    expect(items.getByRole<HTMLInputElement>('checkbox', { name: 'ウ' }).checked).toBe(true);
    expect(items.getByRole('button', { name: 'Actions pour « ア »' })).toBeTruthy();
  });

  it('offers the grid with longer things to know too, and keeps the display chosen', async () => {
    const { repo, space } = await japanese();
    const skill = await repo.createSkill({ spaceId: space.id, title: 'Katakana' });
    for (const label of ['ア', 'イ', 'ウ', 'エ', 'Les sons voisés']) {
      await repo.addSkillItem(skill, label);
    }
    const first = renderApp(`/fiches/${skill}`, repo);

    let items = within(await screen.findByRole('region', { name: 'Choses à savoir' }));
    expect(await items.findByRole('button', { name: 'Liste', pressed: true })).toBeTruthy();
    await first.user.click(items.getByRole('button', { name: 'Grille' }));
    expect(
      await items.findByRole('button', { name: 'Les sons voisés', pressed: false }),
    ).toBeTruthy();
    cleanup();

    renderApp(`/fiches/${skill}`, repo);
    items = within(await screen.findByRole('region', { name: 'Choses à savoir' }));
    expect(await items.findByRole('button', { name: 'Grille', pressed: true })).toBeTruthy();
    expect(items.getByRole('button', { name: 'ア', pressed: false })).toBeTruthy();
  });
});
