import { newWidget } from '@damdipedia/shared';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MemoryRepo } from '../src/data/memory-repo';
import { addMonths, localDay } from '../src/lib/dates';
import { newRepo, renderApp } from './render';

const today = localDay();
const lastMonth = `${addMonths(today.slice(0, 7), -1)}-15`;

async function session(
  repo: MemoryRepo,
  spaceId: string,
  text: string,
  date: string,
  minutes: number,
) {
  const id = await repo.fileCaptureAsSession((await repo.createCapture(text)).id, {
    spaceId,
    date,
  });
  await repo.updateEntry(id, { fields: { date, duration_min: minutes } });
  return id;
}

function widget(name: string | RegExp) {
  return within(screen.getByRole('region', { name }));
}

describe('dashboard of a space', () => {
  it('shows its time this month, its skills and its sessions, then keeps the widgets changed', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Guitare', color: 'green', description: null });
    await session(repo, space.id, 'Accords', today, 45);
    await session(repo, space.id, 'Rythme', today, 30);
    await session(repo, space.id, 'Gammes', lastMonth, 60);
    const song = await repo.createType({
      name: 'Morceau',
      icon: 'music',
      fields: [{ key: 'tempo', label: 'Tempo', kind: 'number', unit: 'bpm' }],
    });
    for (const [title, tempo] of [
      ['Wonderwall', 87],
      ['Zombie', 84],
    ] as const) {
      const id = await repo.createEntry({ typeId: song.id, spaceIds: [space.id], title });
      await repo.updateEntry(id, { fields: { tempo } });
    }
    const { user } = renderApp(`/espaces/${space.id}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Tableau de bord' }));
    expect(await screen.findByRole('heading', { name: 'Tableau de bord · Guitare' })).toBeTruthy();
    await waitFor(() => expect(widget('Temps de séance').getByText('1 h 15')).toBeTruthy());
    expect(widget('Temps de séance').getByText('ce mois-ci')).toBeTruthy();
    expect(widget('Compétences en cours').getByText('Aucune compétence en cours.')).toBeTruthy();
    await waitFor(() =>
      expect(
        widget('Dernières séances')
          .getAllByRole('link')
          .map((link) => link.textContent),
      ).toEqual(['Rythme', 'Accords', 'Gammes']),
    );
    expect(await repo.getDashboard(space.id)).toBeNull();

    // A figure on the songs: the total of their tempo, since always.
    await user.click(screen.getByRole('button', { name: 'Ajouter un widget' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('radio', { name: /Chiffre/ }));
    await user.selectOptions(dialog.getByLabelText('De quoi'), 'Morceau');
    await user.selectOptions(dialog.getByLabelText('Compter'), 'Le total de « Tempo »');
    await user.selectOptions(dialog.getByLabelText('Période'), 'Depuis toujours');
    await user.click(dialog.getByRole('button', { name: 'Ajouter' }));
    await waitFor(() => expect(widget('Total : Tempo').getByText('171 bpm')).toBeTruthy());
    expect((await repo.getDashboard(space.id))?.map((saved) => saved.kind)).toEqual([
      'number',
      'skills',
      'latest',
      'number',
    ]);

    await user.click(screen.getByRole('button', { name: 'Actions pour « Total : Tempo »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Régler' }));
    const settings = within(await screen.findByRole('dialog'));
    await user.type(settings.getByLabelText('Titre'), 'Tempo cumulé');
    await user.click(settings.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('region', { name: 'Tempo cumulé' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Actions pour « Temps de séance »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Retirer' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Temps de séance' })).toBeNull(),
    );
    await waitFor(async () =>
      expect((await repo.getDashboard(space.id))?.map((saved) => saved.title)).toEqual([
        '',
        '',
        'Tempo cumulé',
      ]),
    );
  });
});

describe('dashboard of the account', () => {
  it('is folded in the journal: each space by its lead widget, month by month, skills and goals', async () => {
    const repo = newRepo();
    const guitar = await repo.createSpace({ name: 'Guitare', color: 'green', description: null });
    const japanese = await repo.createSpace({ name: 'Japonais', color: 'pink', description: null });
    await session(repo, guitar.id, 'Accords', today, 45);
    await session(repo, japanese.id, 'Kana', today, 20);
    await session(repo, japanese.id, 'Kanji', lastMonth, 90);
    const kana = await repo.createSkill({ spaceId: japanese.id, title: 'Hiragana' });
    await repo.addSkillItem(kana, 'あ');
    await repo.addSkillItem(kana, 'い');
    const [first] = await repo.listSkillItems(kana);
    await repo.updateSkillItem(first!.id, { done: true });
    await repo.createGoals({ titles: ['JLPT N5'], year: null, spaceId: japanese.id });
    // A space with its own dashboard stands by its first widget that is not skills or goals.
    const games = await repo.createSpace({ name: 'Jeux vidéo', color: 'blue', description: null });
    const game = await repo.createType({ name: 'Jeu', icon: 'gamepad', fields: [] });
    await repo.createEntry({ typeId: game.id, spaceIds: [games.id], title: 'Celeste' });
    await repo.saveDashboard(games.id, [
      newWidget('skills', 'a'),
      newWidget('latest', 'b', { source: game.id, title: 'Mes jeux' }),
    ]);
    const { user } = renderApp('/journal', repo);

    expect(screen.queryByRole('region', { name: /Temps de séance/ })).toBeNull();
    await user.click(await screen.findByText('Tableau de bord'));
    await waitFor(() =>
      expect(screen.getAllByRole('region', { name: 'Temps de séance' })).toHaveLength(2),
    );
    const [guitarTime, japaneseTime] = screen.getAllByRole('region', { name: 'Temps de séance' });
    expect(within(guitarTime!).getByText('Guitare')).toBeTruthy();
    expect(within(guitarTime!).getByText('45 min')).toBeTruthy();
    expect(within(japaneseTime!).getByText('20 min')).toBeTruthy();
    await waitFor(() =>
      expect(widget('Mes jeux').getByRole('link', { name: 'Celeste' })).toBeTruthy(),
    );
    expect(widget('Mes jeux').getByText('Jeux vidéo')).toBeTruthy();
    expect(await repo.getDashboard(null)).toBeNull();

    const table = await screen.findByRole('table', {
      name: 'Temps de séance par mois, mois par mois',
    });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(6);
    expect(rows.at(-1)?.textContent).toContain('1 h 05');
    expect(rows.at(-2)?.textContent).toContain('1 h 30');

    await waitFor(() =>
      expect(widget('Compétences en cours').getByRole('link', { name: 'Hiragana' })).toBeTruthy(),
    );
    expect(widget('Compétences en cours').getByText('1 sur 2')).toBeTruthy();
    expect(widget('Objectifs').getByRole('link', { name: 'JLPT N5' })).toBeTruthy();
    // The way to those of the year, in the calendar.
    const year = new Date().getFullYear();
    expect(
      widget('Objectifs')
        .getByRole('link', { name: `Voir ceux de ${year}` })
        .getAttribute('href'),
    ).toBe(`/calendrier?annee=${year}#objectifs`);
  });

  it('leads to the goals of the year from the account only, even without one', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Guitare', color: 'green', description: null });
    await repo.saveDashboard(space.id, [newWidget('goals', 'a')]);
    await repo.saveDashboard(null, [newWidget('goals', 'b')]);
    const inSpace = renderApp(`/espaces/${space.id}`, repo);
    await inSpace.user.click(await screen.findByRole('button', { name: 'Plus' }));
    await inSpace.user.click(await screen.findByRole('menuitem', { name: 'Tableau de bord' }));
    const none = 'Aucun objectif en cours.';
    await waitFor(() => expect(widget('Objectifs').getByText(none)).toBeTruthy());
    expect(widget('Objectifs').queryByRole('link', { name: /Voir ceux de/ })).toBeNull();
    cleanup();

    const { user } = renderApp('/journal', repo);
    await user.click(await screen.findByText('Tableau de bord'));
    await waitFor(() => expect(widget('Objectifs').getByText(none)).toBeTruthy());
    expect(widget('Objectifs').getByRole('link', { name: /Voir ceux de/ })).toBeTruthy();
  });
});
