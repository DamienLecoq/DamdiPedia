import type { GoalStatus } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { goalsOfDay } from '../src/calendar/year-goals';
import type { GoalSummary, Repo } from '../src/data/repo';
import { goalsForSpace } from '../src/space-setup/goals';
import { newRepo, renderApp } from './render';

/**
 * Goals outside the calendar (plan, line 67): in small in their space and on « Aujourd’hui », and
 * taken in by a space created long after them.
 */

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-13T12:00:00') });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

interface Given {
  title: string;
  year?: number;
  status?: GoalStatus;
  target_date?: string;
  /** In « Japonais », the space of the account; in none without it. */
  inSpace?: boolean;
}

async function account(goals: Given[]) {
  const repo = newRepo();
  const japanese = await repo.createSpace({ name: 'Japonais', color: 'blue', description: null });
  const ids: string[] = [];
  for (const { title, year, status = 'open', target_date, inSpace } of goals) {
    const [id = ''] = await repo.createGoals({
      titles: [title],
      year: year ?? null,
      spaceId: inSpace ? japanese.id : null,
    });
    await repo.updateEntry(id, {
      fields: { status, ...(year && { year }), ...(target_date && { target_date }) },
    });
    ids.push(id);
  }
  return { repo, japanese, ids };
}

const goalOf = async (repo: Repo, title: string) =>
  (await repo.listGoals()).find((goal) => goal.title === title);
const sidebar = () => within(screen.getByRole('navigation', { name: 'Navigation principale' }));
const findNewSpace = async () =>
  within(await screen.findByRole('dialog', { name: 'Nouvel espace' }));
type Dialog = Awaited<ReturnType<typeof findNewSpace>>;
/** The goals offered to the new space, with whether it takes them in. */
const offered = (dialog: Dialog) =>
  within(dialog.getByRole('group', { name: 'Ses objectifs' }))
    .queryAllByRole<HTMLInputElement>('checkbox')
    .map((box) => [box.labels?.[0]?.textContent, box.checked]);

describe('the goals of a space', () => {
  it('are one line, which unfolds into all of them', async () => {
    const { repo, japanese, ids } = await account([
      { title: 'Lire un manga', status: 'reached', inSpace: true },
      { title: 'Lire un roman', status: 'abandoned', inSpace: true },
      { title: 'Lire un menu', year: 2026, inSpace: true },
      { title: 'Passer le JLPT', target_date: '2027-07-04', inSpace: true },
      { title: 'Passer le permis', year: 2026 },
    ]);
    const { user } = renderApp(`/espaces/${japanese.id}`, repo);
    const goals = within(await screen.findByRole('region', { name: 'Objectifs' }));
    const line = goals.getByRole('button');
    // Those still open only, and nothing else until asked.
    expect(line.textContent).toBe('ObjectifsLire un menu · Passer le JLPT');
    expect(goals.queryAllByRole('link')).toEqual([]);

    await user.click(line);
    expect(goals.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Lire un menuPour 2026',
      'Passer le JLPTPour le 4 juillet 2027',
      'Lire un mangaAtteint',
      'Lire un romanAbandonné',
    ]);
    expect(goals.getAllByRole('link')[0]?.getAttribute('href')).toBe(`/fiches/${ids[2]}`);
    expect(line.getAttribute('aria-expanded')).toBe('true');
    await user.click(line);
    expect(goals.queryAllByRole('link')).toEqual([]);
  });

  it('say only how many were reached once none is open, and nothing when all were given up', async () => {
    const { repo, japanese, ids } = await account([
      { title: 'Lire un manga', status: 'reached', inSpace: true },
      { title: 'Lire un menu', status: 'reached', inSpace: true },
      { title: 'Lire un roman', status: 'abandoned', inSpace: true },
    ]);
    const first = renderApp(`/espaces/${japanese.id}`, repo);
    const goals = within(await screen.findByRole('region', { name: 'Objectifs' }));
    expect(goals.getByRole('button').textContent).toBe('Objectifs2 objectifs atteints');
    first.unmount();

    for (const id of ids) await repo.updateEntry(id, { fields: { status: 'abandoned' } });
    renderApp(`/espaces/${japanese.id}`, repo);
    await screen.findByRole('region', { name: 'Compétences' });
    expect(screen.queryByRole('region', { name: 'Objectifs' })).toBeNull();
  });

  it('leave the block that starts following skills to the skills', async () => {
    const { repo, japanese } = await account([{ title: 'Lire un manga', inSpace: true }]);
    renderApp(`/espaces/${japanese.id}`, repo);
    const track = within(await screen.findByRole('region', { name: 'Compétences' }));
    expect(track.getAllByRole('button').map((one) => one.textContent)).toEqual([
      'Nouvelle compétence',
    ]);
    expect(track.queryByText(/objectif/)).toBeNull();
  });
});

describe('a goal written before its space', () => {
  it('is taken in by the space that speaks of it, whatever the accents', async () => {
    const { repo } = await account([
      { title: 'Commence à apprendre la guitare electrique', year: 2026 },
      { title: 'Passer le permis', year: 2026 },
    ]);
    const { user, router, queryClient } = renderApp('/', repo);
    // As in the app, what was just read is not read again by itself.
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 30_000 } });
    await user.click(await sidebar().findByRole('button', { name: 'Nouvel espace' }));
    const dialog = await findNewSpace();
    // Nothing is chosen for a space without a name.
    await waitFor(() => expect(offered(dialog)).toEqual([]));
    await user.type(dialog.getByLabelText('Nom'), 'Guitare Électrique');
    expect(offered(dialog)).toEqual([['Commence à apprendre la guitare electrique', true]]);
    await user.click(dialog.getByRole('button', { name: 'Commencer vide' }));

    await screen.findByRole('heading', { level: 1, name: 'Guitare Électrique' });
    const goal = await goalOf(repo, 'Commence à apprendre la guitare electrique');
    expect(router.state.location.pathname).toBe(`/espaces/${goal?.space_ids[0]}`);
    expect((await goalOf(repo, 'Passer le permis'))?.space_ids).toEqual([]);
    // Seen there at once: the creation had the goals read again.
    const line = within(await screen.findByRole('region', { name: 'Objectifs' }));
    expect(line.getByRole('link').textContent).toBe(
      'Commence à apprendre la guitare electriquePour 2026',
    );
  });

  it('may be left out, and any other without a space put in', async () => {
    const { repo } = await account([
      { title: 'Apprendre la guitare' },
      { title: 'Jouer devant des amis' },
      { title: 'Acheter un ampli' },
      { title: 'Finir un livre', status: 'reached' },
      { title: 'Lire un manga', inSpace: true },
    ]);
    const { user } = renderApp('/', repo);
    await user.click(await sidebar().findByRole('button', { name: 'Nouvel espace' }));
    const dialog = await findNewSpace();
    await user.type(dialog.getByLabelText('Nom'), 'Guitare');
    const more = dialog.getByRole('button', { name: 'Choisir parmi tes objectifs sans espace' });
    await user.click(more);
    expect(offered(dialog)).toEqual([
      ['Apprendre la guitare', true],
      ['Jouer devant des amis', false],
      ['Acheter un ampli', false],
    ]);
    await user.click(dialog.getByRole('checkbox', { name: 'Apprendre la guitare' }));
    await user.click(dialog.getByRole('checkbox', { name: 'Jouer devant des amis' }));
    // Folded again, the one chosen stays in view; so does it under another name.
    await user.click(more);
    await user.type(dialog.getByLabelText('Nom'), ' et chant');
    expect(offered(dialog)).toEqual([['Jouer devant des amis', true]]);
    await user.click(dialog.getByRole('button', { name: 'Commencer vide' }));

    await screen.findByRole('heading', { level: 1, name: 'Guitare et chant' });
    const space = (await repo.listSpaces()).find((one) => one.name === 'Guitare et chant');
    const inside = (await repo.listGoals()).filter((goal) =>
      goal.space_ids.includes(space?.id ?? ''),
    );
    expect(inside.map((goal) => goal.title)).toEqual(['Jouer devant des amis']);
  });

  it('is told to the AI that sets the space up, which creates it with the goal', async () => {
    const { repo } = await account([
      { title: 'Jouer Wonderwall à la guitare', year: 2026 },
      { title: 'Passer le permis' },
    ]);
    const api = {
      setupQuestions: vi.fn(() =>
        Promise.resolve({ questions: [{ text: 'Que veux-tu suivre ?', examples: [] }] }),
      ),
      setupProposal: vi.fn(() =>
        Promise.resolve({
          types: [
            {
              id: '5d1c2b3a-0000-4000-8000-000000000001',
              name: 'Morceau',
              icon: 'music',
              reason: 'Tes morceaux.',
              blocks: [],
              fields: [],
            },
          ],
          reuse: [],
          views: [],
          skills: [],
        }),
      ),
    };
    const { user } = renderApp('/', repo, api);
    await user.click(await sidebar().findByRole('button', { name: 'Nouvel espace' }));
    const dialog = await findNewSpace();
    await user.type(dialog.getByLabelText('Nom'), 'Guitare');
    await waitFor(() => expect(offered(dialog)).toHaveLength(1));
    await user.click(dialog.getByRole('button', { name: 'Continuer avec l’IA' }));

    const told = {
      name: 'Guitare',
      description: null,
      goals: ['Jouer Wonderwall à la guitare'],
    };
    await screen.findByRole('dialog', { name: 'Que veux-tu suivre ?' });
    expect(api.setupQuestions).toHaveBeenCalledWith(told);
    await user.click(screen.getByRole('button', { name: 'Je ne sais pas' }));
    await screen.findByRole('dialog', { name: 'Vérifie avant de créer' });
    expect(api.setupProposal).toHaveBeenCalledWith({
      ...told,
      answers: [{ question: 'Que veux-tu suivre ?', answer: null }],
    });
    await user.click(screen.getByRole('button', { name: 'Tout valider' }));

    await screen.findByRole('heading', { level: 1, name: 'Guitare' });
    const space = (await repo.listSpaces()).find((one) => one.name === 'Guitare');
    expect((await goalOf(repo, 'Jouer Wonderwall à la guitare'))?.space_ids).toEqual([space?.id]);
    expect((await goalOf(repo, 'Passer le permis'))?.space_ids).toEqual([]);
  });

  it('gets its space from its own page, without leaving it', async () => {
    const { repo, ids } = await account([{ title: 'Apprendre à coudre', year: 2026 }]);
    const { user, router } = renderApp(`/fiches/${ids[0]}`, repo);
    await user.click(await screen.findByRole('button', { name: 'Espaces' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Nouvel espace' }));
    const dialog = await findNewSpace();
    // Made for it: chosen before a name is given, and whatever the name.
    await waitFor(() => expect(offered(dialog)).toEqual([['Apprendre à coudre', true]]));
    await user.type(dialog.getByLabelText('Nom'), 'Textile');
    expect(offered(dialog)).toEqual([['Apprendre à coudre', true]]);
    await user.click(dialog.getByRole('button', { name: 'Commencer vide' }));

    const chips = within(await screen.findByRole('group', { name: 'Espaces de la fiche' }));
    expect(await chips.findByRole('link', { name: 'Textile' })).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/fiches/${ids[0]}`);
  });

  it('gets one more space from its own page, even reached, whatever the name', async () => {
    const { repo, japanese, ids } = await account([
      { title: 'Lire un manga', status: 'reached', inSpace: true },
    ]);
    const { user } = renderApp(`/fiches/${ids[0]}`, repo);
    await user.click(await screen.findByRole('button', { name: 'Espaces' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Nouvel espace' }));
    const dialog = await findNewSpace();
    await waitFor(() => expect(offered(dialog)).toEqual([['Lire un manga', true]]));
    await user.type(dialog.getByLabelText('Nom'), 'Lectures');
    expect(offered(dialog)).toEqual([['Lire un manga', true]]);
    await user.click(dialog.getByRole('button', { name: 'Commencer vide' }));

    const chips = within(await screen.findByRole('group', { name: 'Espaces de la fiche' }));
    expect(await chips.findByRole('link', { name: 'Lectures' })).toBeTruthy();
    const added = (await repo.listSpaces()).find((one) => one.name === 'Lectures');
    expect((await goalOf(repo, 'Lire un manga'))?.space_ids).toEqual([japanese.id, added?.id]);
  });

  it('is not left behind by a space made for it before the goals are read', async () => {
    const { repo, ids } = await account([{ title: 'Apprendre à coudre', year: 2026 }]);
    const { user } = renderApp(`/fiches/${ids[0]}`, {
      ...repo,
      listGoals: () => Promise.reject(new Error('no answer')),
    });
    await user.click(await screen.findByRole('button', { name: 'Espaces' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Nouvel espace' }));
    const dialog = await findNewSpace();
    await user.type(dialog.getByLabelText('Nom'), 'Textile');
    expect(dialog.queryByRole('group', { name: 'Ses objectifs' })).toBeNull();
    await user.click(dialog.getByRole('button', { name: 'Commencer vide' }));

    const chips = within(await screen.findByRole('group', { name: 'Espaces de la fiche' }));
    expect(await chips.findByRole('link', { name: 'Textile' })).toBeTruthy();
  });

  it('shares the way to a new space with any other entry', async () => {
    const { repo, japanese } = await account([]);
    const type = await repo.createType({ name: 'Mot', icon: null, fields: [] });
    const entry = await repo.createEntry({
      typeId: type.id,
      spaceIds: [japanese.id],
      title: 'Neko',
    });
    const { user, router } = renderApp(`/fiches/${entry}`, repo);
    await user.click(await screen.findByRole('button', { name: 'Espaces' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Nouvel espace' }));
    const dialog = await findNewSpace();
    // No goal to take in: nothing is said of them.
    expect(dialog.queryByRole('group', { name: 'Ses objectifs' })).toBeNull();
    await user.type(dialog.getByLabelText('Nom'), 'Animaux');
    await user.click(dialog.getByRole('button', { name: 'Commencer vide' }));

    const chips = within(await screen.findByRole('group', { name: 'Espaces de la fiche' }));
    expect(await chips.findByRole('link', { name: 'Animaux' })).toBeTruthy();
    expect(chips.getByRole('link', { name: 'Japonais' })).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/fiches/${entry}`);
  });
});

const goal = (title: string, fields: Partial<GoalSummary> = {}): GoalSummary => ({
  id: title,
  title,
  space_ids: [],
  status: 'open',
  year: null,
  target_date: null,
  created_at: '2026-01-01T00:00:00Z',
  ...fields,
});
const titlesOf = (goals: GoalSummary[]) => goals.map((one) => one.title);

describe('which goals a new space may take in', () => {
  const about = (title: string, name: string) =>
    goalsForSpace([goal(title)], name).about.length === 1;

  it('those that say every word of its name', () => {
    expect(about('Commence à apprendre la guitare electrique', 'Guitare électrique')).toBe(true);
    expect(about('Apprendre la guitare', 'Guitare électrique')).toBe(false);
    expect(about('Jouer aux échecs', 'Échecs')).toBe(true);
    expect(about('Finir un jeu', 'Jeux')).toBe(true);
    expect(about('Finir deux jeux vidéo', 'Jeu vidéo')).toBe(true);
    // Small words say nothing of a space.
    expect(about('Passer le permis de conduire', 'Le permis')).toBe(true);
    expect(about('Passer le permis', 'Le')).toBe(false);
    // A short name is a whole word.
    expect(about('Progresser au go', 'Go')).toBe(true);
    expect(about('Goûter dix fromages', 'Go')).toBe(false);
    expect(about('Écrire un moteur en C++', 'C++')).toBe(true);
    expect(about('Aller au Japon', '')).toBe(false);
  });

  it('then the others without a space; never one reached or given up', () => {
    const goals = [
      goal('Passer le permis'),
      goal('Lire un manga', { space_ids: ['japanese'] }),
      goal('Chanter à la guitare', { space_ids: ['singing'] }),
      goal('Apprendre la guitare'),
      goal('Acheter une guitare', { status: 'reached' }),
      goal('Courir', { status: 'abandoned' }),
    ];
    const { about, others } = goalsForSpace(goals, 'Guitare');
    // One its name speaks of is offered even from another space.
    expect(titlesOf(about)).toEqual(['Chanter à la guitare', 'Apprendre la guitare']);
    expect(titlesOf(others)).toEqual(['Passer le permis']);

    // The one it is made for is always offered: reached, or in another space of another name.
    const madeFor = (id: string) => goalsForSpace(goals, 'Guitare', id);
    expect(titlesOf(madeFor('Courir').about)).toEqual([
      'Courir',
      'Chanter à la guitare',
      'Apprendre la guitare',
    ]);
    expect(titlesOf(madeFor('Lire un manga').about)[0]).toBe('Lire un manga');
    expect(titlesOf(madeFor('Passer le permis').others)).toEqual([]);
  });

  it('leaves one in another space there unless it is chosen', async () => {
    const { repo, japanese } = await account([{ title: 'Lire un manga', inSpace: true }]);
    const { user } = renderApp('/', repo);
    await user.click(await sidebar().findByRole('button', { name: 'Nouvel espace' }));
    const dialog = await findNewSpace();
    await user.type(dialog.getByLabelText('Nom'), 'Manga');
    await waitFor(() => expect(offered(dialog)).toEqual([['Lire un manga', false]]));
    await user.click(dialog.getByRole('checkbox', { name: 'Lire un manga' }));
    // Chosen, it stays whatever the name becomes.
    await user.type(dialog.getByLabelText('Nom'), ' et romans');
    expect(offered(dialog)).toEqual([['Lire un manga', true]]);
    await user.click(dialog.getByRole('button', { name: 'Commencer vide' }));
    await screen.findByRole('heading', { level: 1, name: 'Manga et romans' });
    const manga = (await repo.listSpaces()).find((one) => one.name === 'Manga et romans');
    expect((await goalOf(repo, 'Lire un manga'))?.space_ids).toEqual([japanese.id, manga?.id]);
  });
});

describe('the reminder of « Aujourd’hui »', () => {
  const findReminder = async () =>
    within(await screen.findByRole('region', { name: 'Ce que tu aimerais faire en 2026' }));

  it('shows a few open goals of the year, and leads to all of them', async () => {
    const { repo, ids } = await account([
      { title: 'Passer le permis', year: 2026 },
      { title: 'Aller au Japon', year: 2026, status: 'reached' },
      { title: 'Lire un manga', target_date: '2026-12-31', inSpace: true },
      { title: 'Apprendre à coudre', year: 2027 },
      { title: 'Un jour peut-être' },
    ]);
    const { user, router } = renderApp('/', repo);
    const reminder = await findReminder();
    expect(
      reminder.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['Ce que tu aimerais faire en 2026', '/calendrier?annee=2026#objectifs'],
      ['Passer le permis', `/fiches/${ids[0]}`],
      ['Lire un manga', `/fiches/${ids[2]}`],
    ]);
    // Nothing to tick there: it only reminds.
    expect(reminder.queryByRole('checkbox')).toBeNull();
    await user.click(reminder.getByRole('link', { name: 'Ce que tu aimerais faire en 2026' }));
    expect(router.state.location.pathname).toBe('/calendrier');
  });

  it('is not there without a goal for this year', async () => {
    const { repo } = await account([{ title: 'Apprendre à coudre', year: 2027 }]);
    renderApp('/', repo);
    await sidebar().findByRole('link', { name: 'Japonais' });
    await waitFor(async () => expect(await repo.listGoals()).toHaveLength(1));
    expect(screen.queryByRole('region', { name: /Ce que tu aimerais/ })).toBeNull();
  });

  it('shows others the next day when there are more than three', () => {
    const goals = ['a', 'b', 'c', 'd', 'e'].map((title) => goal(title, { year: 2026 }));
    const days = ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'];
    const shown = days.map((day) => titlesOf(goalsOfDay(goals, day)).join(''));
    // Three a day, each following the last of the day before, and the same all day long.
    expect(new Set(shown).size).toBe(5);
    for (const [index, three] of shown.entries()) {
      expect(three).toHaveLength(3);
      const next = shown[index + 1];
      if (next) expect('abcdeabcde').toContain((three.at(-1) ?? '') + (next[0] ?? ''));
    }
    expect(titlesOf(goalsOfDay(goals.slice(0, 3), '2026-12-14'))).toEqual(['a', 'b', 'c']);
  });
});
