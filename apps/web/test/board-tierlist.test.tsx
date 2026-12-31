import type { FieldDef } from '@damdipedia/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MemoryRepo } from '../src/data/memory-repo';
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

/** A space of games: Zelda is the latest changed. */
async function games(repo: MemoryRepo = newRepo()) {
  const space = await repo.createSpace({ name: 'Jeux', color: 'green', description: null });
  const game = await repo.createType({ name: 'Jeu', icon: 'gamepad-2', fields: [STATUS, NOTE] });
  const ids: Record<string, string> = {};
  for (const [title, fields] of [
    ['Hades', { statut: 'en_cours', note: 19 }],
    ['Celeste', { statut: 'backlog' }],
    ['Zelda', { statut: 'fini', note: 17 }],
  ] as const) {
    const id = await repo.createEntry({ typeId: game.id, spaceIds: [space.id], title });
    await repo.updateEntry(id, { fields });
    ids[title] = id;
  }
  return { repo, space, game, ids };
}

/** What a drag carries between the events of one drag: jsdom has no DataTransfer of its own. */
function dragData() {
  const data = new Map<string, string>();
  const types: string[] = [];
  return {
    types,
    dropEffect: 'none',
    effectAllowed: 'all',
    setData: (type: string, value: string) => {
      data.set(type, value);
      types.push(type);
    },
    getData: (type: string) => data.get(type) ?? '',
  };
}

/** Drags the card holding `title` onto `target`. */
function drag(title: string, target: HTMLElement) {
  const card = screen.getByRole('link', { name: title }).parentElement;
  if (!card) throw new Error(`no card for ${title}`);
  const dataTransfer = dragData();
  fireEvent.dragStart(card, { dataTransfer });
  fireEvent.dragOver(target, { dataTransfer });
  fireEvent.drop(target, { dataTransfer });
  fireEvent.dragEnd(card, { dataTransfer });
}

async function newView(user: ReturnType<typeof renderApp>['user'], layout: string, name?: string) {
  await user.click(await screen.findByRole('button', { name: 'Nouvelle vue' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Nouvelle vue' }));
  await user.click(dialog.getByRole('radio', { name: new RegExp(`^${layout}`) }));
  if (name) await user.type(dialog.getByLabelText('Nom de la vue'), name);
  return dialog;
}

function titlesIn(region: HTMLElement) {
  return within(region)
    .queryAllByRole('link')
    .map((link) => link.textContent);
}

describe('columns views', () => {
  it('shows a column per status, and a card moved changes the status of its entry', async () => {
    const { repo, space, ids } = await games();
    const { user } = renderApp(`/espaces/${space.id}`, repo);

    const dialog = await newView(user, 'Colonnes', 'Par statut');
    expect(dialog.getByRole<HTMLSelectElement>('combobox', { name: 'Colonnes selon' }).value).toBe(
      'statut',
    );
    await user.click(dialog.getByRole('button', { name: 'Créer la vue' }));

    const board = await screen.findByRole('group', { name: 'Colonnes de la vue « Par statut »' });
    const column = (name: string) => within(board).getByRole('region', { name });
    expect(titlesIn(column('Backlog, 1 fiche'))).toEqual(['Celeste']);
    expect(titlesIn(column('En cours, 1 fiche'))).toEqual(['Hades']);
    expect(within(board).getByRole('img', { name: '19 sur 20' })).toBeTruthy();

    // From the keyboard: the "Déplacer" menu of the card.
    await user.click(within(board).getByRole('button', { name: 'Déplacer « Celeste »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Vers « En cours »' }));
    expect(titlesIn(column('En cours, 2 fiches'))).toEqual(['Celeste', 'Hades']);
    await waitFor(async () => {
      expect((await repo.getEntry(ids.Celeste ?? ''))?.fields).toMatchObject({
        statut: 'en_cours',
      });
    }, SAVE);

    // With the mouse: dragged onto another column.
    drag('Hades', column('Fini, 1 fiche'));
    expect(titlesIn(await within(board).findByRole('region', { name: 'Fini, 2 fiches' }))).toEqual([
      'Hades',
      'Zelda',
    ]);
    await waitFor(async () => {
      expect((await repo.getEntry(ids.Hades ?? ''))?.fields).toEqual({
        statut: 'fini',
        note: 19,
      });
    }, SAVE);

    const [view] = await repo.listViews(space.id);
    expect(view).toMatchObject({ layout: 'board', config: { group_by: 'statut' } });
  });

  it('needs a type with a status or a choice', async () => {
    const { repo, space } = await games();
    await repo.createType({ name: 'Note', icon: null, fields: [] });
    const { user } = renderApp(`/espaces/${space.id}`, repo);

    const dialog = await newView(user, 'Colonnes');
    await user.selectOptions(dialog.getByLabelText('Fiches affichées'), '');
    expect(dialog.getByText(/Une vue en colonnes montre un seul type/)).toBeTruthy();
    expect(dialog.getByRole<HTMLButtonElement>('button', { name: 'Créer la vue' }).disabled).toBe(
      true,
    );
  });
});

describe('tier lists', () => {
  it('places entries in tiers with the menu and the mouse, and keeps their order', async () => {
    const { repo, space, ids } = await games();
    const { user } = renderApp(`/espaces/${space.id}`, repo);

    const dialog = await newView(user, 'Tier list', 'Switch 2');
    await user.click(dialog.getByRole('button', { name: 'Créer la vue' }));

    const list = await screen.findByRole('group', { name: 'Tier list « Switch 2 »' });
    const tier = (name: string) => within(list).getByRole('region', { name });
    expect(
      within(list)
        .getAllByRole('heading')
        .map((heading) => heading.textContent),
    ).toEqual(['S', 'A', 'B', 'C', 'D']);
    const waiting = () => screen.getByRole('region', { name: 'À classer' });
    expect(titlesIn(waiting())).toEqual(['Zelda', 'Celeste', 'Hades']);

    await user.click(screen.getByRole('button', { name: 'Déplacer « Zelda »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Ranger en S' }));
    expect(titlesIn(tier('S, 1 fiche'))).toEqual(['Zelda']);

    // Dropped on Zelda's card: before it.
    drag('Hades', screen.getByRole('link', { name: 'Zelda' }).closest('li') as HTMLElement);
    expect(titlesIn(await within(list).findByRole('region', { name: 'S, 2 fiches' }))).toEqual([
      'Hades',
      'Zelda',
    ]);
    // Dropped on an empty tier.
    drag('Celeste', tier('B, 0 fiche'));
    expect(titlesIn(await within(list).findByRole('region', { name: 'B, 1 fiche' }))).toEqual([
      'Celeste',
    ]);
    expect(screen.getByText('Toutes les fiches sont classées.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Déplacer « Hades »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Reculer d’une place' }));
    expect(titlesIn(tier('S, 2 fiches'))).toEqual(['Zelda', 'Hades']);

    const [view] = await repo.listViews(space.id);
    await waitFor(async () => {
      const placed = await repo.listPlacements(view?.id ?? '');
      expect(
        placed.filter((placement) => placement.tier === 's').map((placement) => placement.entry_id),
      ).toEqual([ids.Zelda, ids.Hades]);
      expect(placed.find((placement) => placement.entry_id === ids.Celeste)?.tier).toBe('b');
    }, SAVE);

    // Back to the entries not placed, dragged there.
    drag('Celeste', waiting());
    expect(titlesIn(await screen.findByRole('region', { name: 'À classer' }))).toEqual(['Celeste']);
    await waitFor(async () => {
      expect(await repo.listPlacements(view?.id ?? '')).toHaveLength(2);
    }, SAVE);
  });

  it('renames, adds and takes away tiers; the entries of a tier taken away wait again', async () => {
    const { repo, space, ids } = await games();
    const view = await repo.createView({
      spaceId: space.id,
      typeId: null,
      name: 'Tous les temps',
      layout: 'tierlist',
    });
    await repo.applyKeptChanges({
      checks: [],
      places: [
        { view_id: view.id, entry_id: ids.Zelda ?? '', tier: 's', rank: 0 },
        { view_id: view.id, entry_id: ids.Hades ?? '', tier: 'a', rank: 0 },
      ],
    });
    const { user } = renderApp(`/espaces/${space.id}?vue=${view.id}`, repo);

    const list = await screen.findByRole('group', { name: 'Tier list « Tous les temps »' });
    expect(titlesIn(within(list).getByRole('region', { name: 'S, 1 fiche' }))).toEqual(['Zelda']);

    await user.click(screen.getByRole('button', { name: 'Modifier la vue' }));
    const settings = within(await screen.findByRole('dialog', { name: 'Modifier la vue' }));
    expect(settings.queryByLabelText('Regrouper par')).toBeNull();
    await user.clear(settings.getByLabelText('Nom du palier 2'));
    expect(settings.getByText('Chaque palier a besoin d’un nom.')).toBeTruthy();
    await user.type(settings.getByLabelText('Nom du palier 2'), 'Top');
    await user.click(settings.getByRole('button', { name: 'Retirer le palier 1' }));
    await user.click(settings.getByRole('button', { name: 'Ajouter un palier' }));
    expect(settings.getByLabelText<HTMLInputElement>('Nom du palier 5').value).toBe('E');
    await user.selectOptions(settings.getByLabelText('Couleur du palier 5'), 'violet');
    await user.click(settings.getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(
      within(screen.getByRole('group', { name: 'Tier list « Tous les temps »' }))
        .getAllByRole('heading')
        .map((heading) => heading.textContent),
    ).toEqual(['Top', 'B', 'C', 'D', 'E']);
    expect(titlesIn(screen.getByRole('region', { name: 'Top, 1 fiche' }))).toEqual(['Hades']);
    expect(titlesIn(screen.getByRole('region', { name: 'À classer' }))).toEqual([
      'Zelda',
      'Celeste',
    ]);
    await waitFor(async () => {
      expect((await repo.listPlacements(view.id)).map((placement) => placement.tier)).toEqual([
        'a',
      ]);
    }, SAVE);
    const [saved] = await repo.listViews(space.id);
    expect(saved?.config.tiers?.map(({ label, color }) => `${label}:${color}`)).toEqual([
      'Top:orange',
      'B:amber',
      'C:lime',
      'D:teal',
      'E:violet',
    ]);
  });
});
