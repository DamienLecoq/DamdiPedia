import type { FieldDef } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MemoryRepo } from '../src/data/memory-repo';
import { addMonths, formatCalendarDay, formatMonth, localDay } from '../src/lib/dates';
import { newRepo, renderApp } from './render';

const SAVE = { timeout: 3000 };

const STATUS: FieldDef = {
  key: 'statut',
  label: 'Statut',
  kind: 'status',
  options: [
    { value: 'backlog', label: 'Backlog' },
    { value: 'en_cours', label: 'En cours' },
    { value: 'fini', label: 'Fini' },
  ],
};
const NOTE: FieldDef = { key: 'note', label: 'Note', kind: 'rating20' };
const TRAILER: FieldDef = { key: 'bande', label: 'Bande-annonce', kind: 'youtube' };

/** A space of games: Zelda, finished, is the latest changed. */
async function games(repo: MemoryRepo = newRepo()) {
  const space = await repo.createSpace({ name: 'Jeux', color: 'green', description: null });
  const game = await repo.createType({
    name: 'Jeu',
    icon: 'gamepad-2',
    fields: [STATUS, NOTE, TRAILER],
  });
  const add = async (title: string, fields: Record<string, unknown>) => {
    const id = await repo.createEntry({ typeId: game.id, spaceIds: [space.id], title });
    await repo.updateEntry(id, { fields });
    return id;
  };
  await add('Hades', { statut: 'en_cours', note: 19 });
  await add('Celeste', { statut: 'backlog' });
  await add('Zelda', {
    statut: 'fini',
    note: 17,
    bande: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  });
  return { repo, space, game };
}

function rowTitles() {
  return screen.getAllByRole('rowheader').map((cell) => cell.textContent);
}

describe('views of a space', () => {
  it('shows every entry in a table, sorted by a click on a column header', async () => {
    const { repo, space } = await games();
    const { user } = renderApp(`/espaces/${space.id}`, repo);

    expect(
      await screen.findByRole('button', { name: 'Toutes les fiches', pressed: true }),
    ).toBeTruthy();
    expect(
      await screen.findByRole('table', { name: 'Fiches de la vue « Toutes les fiches »' }),
    ).toBeTruthy();
    expect(screen.getByText('3 fiches')).toBeTruthy();
    // The latest changed first.
    expect(rowTitles()).toEqual(['Zelda', 'Celeste', 'Hades']);

    await user.click(screen.getByRole('button', { name: 'Trier par Titre' }));
    expect(rowTitles()).toEqual(['Celeste', 'Hades', 'Zelda']);
    expect(screen.getByText('3 fiches · Triée par titre')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Trier par Titre' }));
    expect(rowTitles()).toEqual(['Zelda', 'Hades', 'Celeste']);
    await user.click(screen.getByRole('button', { name: 'Trier par Titre' }));
    expect(rowTitles()).toEqual(['Zelda', 'Celeste', 'Hades']);
  });

  it('makes a view of a type, then filters, groups and sorts it, and keeps it', async () => {
    const { repo, space, game } = await games();
    const { user } = renderApp(`/espaces/${space.id}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Nouvelle vue' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Nouvelle vue' }));
    // The space's only type is chosen; the name can stay empty: the type's is taken.
    expect(
      dialog.getByRole<HTMLSelectElement>('combobox', { name: 'Fiches affichées' }).value,
    ).toBe(game.id);
    await user.click(dialog.getByRole('button', { name: 'Créer la vue' }));

    expect(await screen.findByRole('button', { name: 'Jeu', pressed: true })).toBeTruthy();
    const table = within(await screen.findByRole('table', { name: 'Fiches de la vue « Jeu »' }));
    expect(table.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Titre',
      'Statut',
      'Note',
      'Bande-annonce',
      'Modifiée',
    ]);
    expect(table.getByRole('img', { name: '19 sur 20' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Modifier la vue' }));
    const settings = within(await screen.findByRole('dialog', { name: 'Modifier la vue' }));
    await user.clear(settings.getByLabelText('Nom de la vue'));
    await user.type(settings.getByLabelText('Nom de la vue'), 'Mes jeux');
    await user.selectOptions(settings.getByLabelText('Trier par'), 'note');
    await user.selectOptions(settings.getByLabelText('Ordre'), 'desc');
    await user.click(settings.getByRole('button', { name: 'Ajouter un filtre' }));
    await user.selectOptions(settings.getByLabelText('Champ du filtre 1'), 'statut');
    await user.click(settings.getByRole('button', { name: 'En cours', pressed: false }));
    await user.click(settings.getByRole('button', { name: 'Fini', pressed: false }));
    await user.selectOptions(settings.getByLabelText('Regrouper par'), 'statut');
    await user.click(settings.getByRole('checkbox', { name: 'Bande-annonce' }));
    await user.click(settings.getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Mes jeux', pressed: true })).toBeTruthy();
    expect(
      screen.getByText('2 fiches · Triée par note, décroissant · 1 filtre · regroupée par statut'),
    ).toBeTruthy();
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).not.toContain(
      'Bande-annonce',
    );
    // Groups in the order of the status.
    expect(screen.getByRole('columnheader', { name: 'En cours · 1' })).toBeTruthy();
    expect(rowTitles()).toEqual(['Hades', 'Zelda']);

    const [view] = await repo.listViews(space.id);
    expect(view).toMatchObject({
      name: 'Mes jeux',
      type_id: game.id,
      layout: 'table',
      config: {
        sort: { key: 'note', dir: 'desc' },
        filters: [{ key: 'statut', op: 'is', value: ['en_cours', 'fini'] }],
        group_by: 'statut',
        hidden: ['$created', 'bande'],
      },
    });
  });

  it('shows a gallery of covers, and deletes a view without touching the entries', async () => {
    const { repo, space } = await games();
    const { user, router } = renderApp(`/espaces/${space.id}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Nouvelle vue' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Nouvelle vue' }));
    await user.click(dialog.getByRole('radio', { name: /Galerie/ }));
    await user.type(dialog.getByLabelText('Nom de la vue'), 'Couvertures');
    await user.click(dialog.getByRole('button', { name: 'Créer la vue' }));

    expect(await screen.findByRole('button', { name: 'Couvertures', pressed: true })).toBeTruthy();
    // The YouTube field covers the cards; an entry without one shows its type's icon.
    const cards = await screen.findAllByRole('link', { name: /Zelda|Hades|Celeste/ });
    expect(cards).toHaveLength(3);
    const zelda = cards.find((card) => card.textContent.includes('Zelda'));
    expect(zelda?.querySelector('img')?.getAttribute('src')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    );
    expect(zelda?.textContent).toContain('Statut :Fini');
    expect(new URLSearchParams(router.state.location.search).get('vue')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Modifier la vue' }));
    await user.click(await screen.findByRole('button', { name: 'Supprimer la vue' }));
    const confirm = within(
      await screen.findByRole('dialog', { name: 'Supprimer la vue « Couvertures » ?' }),
    );
    await user.click(confirm.getByRole('button', { name: 'Supprimer' }));

    expect(
      await screen.findByRole('button', { name: 'Toutes les fiches', pressed: true }),
    ).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Couvertures' })).toBeNull());
    expect(await repo.listViews(space.id)).toEqual([]);
    expect(await repo.listSpaceEntries(space.id)).toHaveLength(3);
  });

  it('tells when the filters leave nothing to show', async () => {
    const { repo, space, game } = await games();
    const view = await repo.createView({
      spaceId: space.id,
      typeId: game.id,
      name: 'Notées 20',
      layout: 'table',
      config: {
        sort: null,
        filters: [{ key: 'note', op: 'gte', value: 20 }],
        group_by: null,
        hidden: [],
        cover: null,
      },
    });
    renderApp(`/espaces/${space.id}?vue=${view.id}`, repo);
    expect(
      await screen.findByText('Aucune fiche ne correspond aux filtres de cette vue.'),
    ).toBeTruthy();
    expect(screen.getByText('0 fiche · 1 filtre')).toBeTruthy();
  });

  it('opens the space on the view chosen to open first, its tab before « Toutes les fiches » (plan, line 56)', async () => {
    const { repo, space, game } = await games();
    await repo.createView({
      spaceId: space.id,
      typeId: game.id,
      name: 'Galerie',
      layout: 'gallery',
    });
    const ongoing = await repo.createView({
      spaceId: space.id,
      typeId: game.id,
      name: 'En cours',
      layout: 'table',
      config: {
        sort: null,
        filters: [{ key: 'statut', op: 'is', value: ['en_cours'] }],
        group_by: null,
        hidden: [],
        cover: null,
      },
    });
    const { user, router } = renderApp(`/espaces/${space.id}`, repo);
    const tabs = async () =>
      within(await screen.findByRole('group', { name: 'Vues de l’espace' }))
        .getAllByRole('button')
        .map((tab) => tab.textContent);

    expect(await tabs()).toEqual(['Toutes les fiches', 'Galerie', 'En cours']);
    await user.click(screen.getByRole('button', { name: 'En cours' }));
    await user.click(screen.getByRole('button', { name: 'Modifier la vue' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Modifier la vue' }));
    const first = dialog.getByRole<HTMLInputElement>('checkbox', {
      name: 'Ouvrir cette vue en premier',
    });
    expect(first.checked).toBe(false);
    await user.click(first);
    await user.click(dialog.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(async () =>
      expect(await tabs()).toEqual(['En cours', 'Toutes les fiches', 'Galerie']),
    );
    expect((await repo.listSpaces())[0]?.default_view_id).toBe(ongoing.id);

    // Back in the space: it opens on its view, "Toutes les fiches" a click away.
    await router.navigate(`/espaces/${space.id}`);
    expect(await screen.findByRole('button', { name: 'En cours', pressed: true })).toBeTruthy();
    expect(rowTitles()).toEqual(['Hades']);
    await user.click(screen.getByRole('button', { name: 'Toutes les fiches' }));
    expect(router.state.location.search).toBe('?vue=toutes');
    expect(rowTitles()).toEqual(['Zelda', 'Celeste', 'Hades']);
    await user.click(screen.getByRole('button', { name: 'En cours' }));
    expect(router.state.location.search).toBe('');

    // Unchecked, the space opens on every entry again.
    await user.click(screen.getByRole('button', { name: 'Modifier la vue' }));
    const again = within(await screen.findByRole('dialog', { name: 'Modifier la vue' }));
    await user.click(again.getByRole('checkbox', { name: 'Ouvrir cette vue en premier' }));
    await user.click(again.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(async () =>
      expect(await tabs()).toEqual(['Toutes les fiches', 'Galerie', 'En cours']),
    );
    expect((await repo.listSpaces())[0]?.default_view_id).toBeNull();
  });

  it('shows a table 24 entries at a time, the next ones on demand (plan, line 56)', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Livres', color: 'blue', description: null });
    const book = await repo.createType({ name: 'Livre', icon: 'book-open', fields: [] });
    for (let n = 1; n <= 30; n += 1) {
      await repo.createEntry({ typeId: book.id, spaceIds: [space.id], title: `Livre ${n}` });
    }
    const { user } = renderApp(`/espaces/${space.id}`, repo);

    expect(await screen.findByText('30 fiches')).toBeTruthy();
    expect(rowTitles()).toHaveLength(24);
    expect(rowTitles()[0]).toBe('Livre 30');
    await user.click(screen.getByRole('button', { name: 'Afficher plus (6 autres)' }));
    expect(rowTitles()).toHaveLength(30);
    expect(screen.queryByRole('button', { name: /Afficher plus/ })).toBeNull();
  });
});

describe('link to an entry', () => {
  /** Lessons pointing to their chapter. */
  async function lessons() {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Japonais', color: 'pink', description: null });
    const chapter = await repo.createType({ name: 'Chapitre', icon: 'book-open', fields: [] });
    const lesson = await repo.createType({
      name: 'Leçon',
      icon: 'graduation-cap',
      fields: [{ key: 'chapitre', label: 'Chapitre', kind: 'entry_ref', ref_type_id: chapter.id }],
    });
    const create = (typeId: string, title: string) =>
      repo.createEntry({ typeId, spaceIds: [space.id], title });
    const kana = await create(chapter.id, 'Les kana');
    await create(chapter.id, 'Les kanji');
    const hiragana = await create(lesson.id, 'Hiragana');
    await create(lesson.id, 'Katakana');
    return { repo, space, chapter, lesson, kana, hiragana };
  }

  it('chooses an entry of the type asked for, and links both', async () => {
    const { repo, kana, hiragana } = await lessons();
    const { user } = renderApp(`/fiches/${hiragana}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Chapitre' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Chapitre' }));
    expect(dialog.getByText('Une fiche de type « Chapitre ».')).toBeTruthy();
    // Only chapters are offered, not the other lesson.
    const results = within(await dialog.findByRole('list', { name: 'Fiches trouvées' }));
    expect(results.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Les kanjiChapitre',
      'Les kanaChapitre',
    ]);
    await user.click(results.getByRole('button', { name: /Les kana/ }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('link', { name: 'Les kana' }).getAttribute('href')).toBe(
      `/fiches/${kana}`,
    );
    await waitFor(
      async () =>
        expect(await repo.listEntryLinks(hiragana)).toMatchObject([
          { kind: 'mentions', outgoing: true, entry_id: kana },
        ]),
      SAVE,
    );
    // The link goes with the field: it cannot be removed from the links section.
    await user.click(await screen.findByText('Liens (1)'));
    expect(await screen.findByText('Chapitre · par le champ « Chapitre »')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retirer le lien avec « Les kana »' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Retirer « Les kana » de ce champ' }));
    expect(screen.getByRole('button', { name: 'Chapitre' }).textContent).toBe('Choisir une fiche');
    await waitFor(async () => expect(await repo.listEntryLinks(hiragana)).toEqual([]), SAVE);
  });

  it('shows the title of the entry pointed to in a view, and groups by it', async () => {
    const { repo, space, lesson, kana, hiragana } = await lessons();
    await repo.updateEntry(hiragana, { fields: { chapitre: kana } });
    const view = await repo.createView({
      spaceId: space.id,
      typeId: lesson.id,
      name: 'Leçons',
      layout: 'table',
      config: { sort: null, filters: [], group_by: 'chapitre', hidden: [], cover: null },
    });
    renderApp(`/espaces/${space.id}?vue=${view.id}`, repo);

    expect(await screen.findByRole('columnheader', { name: 'Les kana · 1' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Non renseigné · 1' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Les kana' }).getAttribute('href')).toBe(
      `/fiches/${kana}`,
    );
  });

  it('is added in the type editor, with the type of the entries it offers', async () => {
    const { repo, chapter } = await lessons();
    const song = await repo.createType({ name: 'Morceau', icon: 'music', fields: [] });
    const { user } = renderApp(`/reglages/types/${song.id}`, repo);

    const form = within(await screen.findByRole('group', { name: 'Ajouter à la fiche' }));
    await user.type(form.getByLabelText('Nom'), 'Album');
    await user.selectOptions(form.getByLabelText('Genre'), 'entry_ref');
    await user.click(form.getByRole('button', { name: 'Ajouter' }));
    await user.selectOptions(await screen.findByLabelText('Fiches proposées'), chapter.id);
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));

    await waitFor(async () =>
      expect((await repo.listTypes()).find((type) => type.id === song.id)?.fields).toEqual([
        { key: 'album', label: 'Album', kind: 'entry_ref', ref_type_id: chapter.id },
      ]),
    );
  });
});

describe('timeline and calendar views', () => {
  const PLAYED: FieldDef = { key: 'jouee', label: 'Jouée le', kind: 'date' };

  async function played(days: Record<string, string | null>) {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Jeux', color: 'green', description: null });
    const game = await repo.createType({ name: 'Jeu', icon: 'gamepad-2', fields: [PLAYED] });
    for (const [title, day] of Object.entries(days)) {
      const id = await repo.createEntry({ typeId: game.id, spaceIds: [space.id], title });
      if (day) await repo.updateEntry(id, { fields: { jouee: day } });
    }
    return { repo, space };
  }

  it('shows a timeline month by month on a date field, the order set in its settings', async () => {
    const { repo, space } = await played({
      Hades: '2026-11-03',
      Celeste: '2026-12-01',
      Zelda: '2026-11-20',
      Tunic: null,
    });
    const { user } = renderApp(`/espaces/${space.id}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Nouvelle vue' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Nouvelle vue' }));
    await user.click(dialog.getByRole('radio', { name: /Frise/ }));
    expect(dialog.getByRole<HTMLSelectElement>('combobox', { name: 'Placer selon' }).value).toBe(
      'jouee',
    );
    await user.click(dialog.getByRole('button', { name: 'Créer la vue' }));

    const timeline = await screen.findByRole('region', { name: 'Frise « Jeu »' });
    const months = () =>
      within(timeline)
        .getAllByRole('heading')
        .map((heading) => heading.textContent);
    expect(months()).toEqual(['Novembre 2026', 'Décembre 2026']);
    const november = within(within(timeline).getByRole('region', { name: 'Novembre 2026' }));
    expect(november.getAllByText(/^(Hades|Zelda)$/).map((title) => title.textContent)).toEqual([
      'Hades',
      'Zelda',
    ]);
    expect(november.getByText('Mar. 3')).toBeTruthy();
    expect(screen.getByText('1 fiche sans date n’apparaît pas ici.')).toBeTruthy();
    expect(screen.getByText('4 fiches · selon : jouée le')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Modifier la vue' }));
    const settings = within(await screen.findByRole('dialog', { name: 'Modifier la vue' }));
    await user.selectOptions(settings.getByLabelText('Ordre'), 'desc');
    await user.click(settings.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(months()).toEqual(['Décembre 2026', 'Novembre 2026']));
  });

  it('shows a calendar of the month, and the entries of a day chosen', async () => {
    const today = localDay();
    const nextMonth = `${addMonths(today.slice(0, 7), 1)}-15`;
    const { repo, space } = await played({ Hades: today, Celeste: nextMonth });
    const { user } = renderApp(`/espaces/${space.id}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Nouvelle vue' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Nouvelle vue' }));
    await user.click(dialog.getByRole('radio', { name: /Calendrier/ }));
    await user.type(dialog.getByLabelText('Nom de la vue'), 'Sessions');
    await user.click(dialog.getByRole('button', { name: 'Créer la vue' }));

    const calendar = within(await screen.findByRole('region', { name: 'Calendrier « Sessions »' }));
    expect(calendar.getByRole('heading', { name: formatMonth(today.slice(0, 7)) })).toBeTruthy();
    expect(calendar.getByRole('link', { name: 'Hades' })).toBeTruthy();
    expect(calendar.queryByRole('link', { name: 'Celeste' })).toBeNull();
    await user.click(
      calendar.getByRole('button', { name: `${formatCalendarDay(today)}, 1 fiche` }),
    );
    const day = within(calendar.getByRole('region', { name: formatCalendarDay(today) }));
    expect(day.getByRole('link', { name: 'Hades' })).toBeTruthy();

    await user.click(calendar.getByRole('button', { name: 'Mois suivant' }));
    expect(calendar.getByRole('link', { name: 'Celeste' })).toBeTruthy();
    await user.click(calendar.getByRole('button', { name: 'Aujourd’hui' }));
    expect(calendar.getByRole('link', { name: 'Hades' })).toBeTruthy();
  });
});
