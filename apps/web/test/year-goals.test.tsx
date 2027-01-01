import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { goalsOfYear, goalsToTakeUp } from '../src/calendar/year-goals';
import { RepoError, type GoalSummary, type Repo } from '../src/data/repo';
import { newRepo, renderApp, setOnline } from './render';

/** What the user would like to do in a year, in the calendar (step 15). */

const SAVE = { timeout: 3000 };
const YEAR = '/calendrier?annee=2026';

// The day these tests happen on: the one of the in-memory base.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-13T12:00:00') });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** An account with a space and the goals given, in their order. */
async function account(goals: Array<Partial<GoalSummary> & { title: string }> = []) {
  const repo = newRepo();
  const japanese = await repo.createSpace({ name: 'Japonais', color: 'blue', description: null });
  const ids: string[] = [];
  for (const { title, year = null, space_ids = [], status, target_date } of goals) {
    const [id = ''] = await repo.createGoals({
      titles: [title],
      year,
      spaceId: space_ids.length > 0 ? japanese.id : null,
    });
    if (status || target_date) {
      await repo.updateEntry(id, {
        fields: {
          status: status ?? 'open',
          ...(year === null ? {} : { year }),
          ...(target_date ? { target_date } : {}),
        },
      });
    }
    ids.push(id);
  }
  return { repo, japanese, ids };
}

const card = (name = 'Ce que tu aimerais faire en 2026') =>
  within(screen.getByRole('region', { name }));
const findCard = async (name = 'Ce que tu aimerais faire en 2026') =>
  within(await screen.findByRole('region', { name }));
const field = (year = 2026) =>
  screen.getByRole<HTMLTextAreaElement>('textbox', { name: `Ajouter un objectif pour ${year}` });
const box = (title: string) =>
  screen.getByRole<HTMLInputElement>('checkbox', { name: `« ${title} » est atteint` });
/** The goals shown, in their order. */
const titles = (name?: string) =>
  card(name)
    .queryAllByRole('checkbox')
    .map((one) => one.getAttribute('aria-label')?.replace(/^« (.*) » est atteint$/, '$1'));
const lineOf = (title: string) => box(title).closest('li')?.textContent;
const goalOf = async (repo: Repo, title: string) =>
  (await repo.listGoals()).find((goal) => goal.title === title);

describe('the goals of a year', () => {
  it('are written one after the other, and stay in that order', async () => {
    const { repo } = await account();
    const { user } = renderApp(YEAR, repo);
    expect(await (await findCard()).findByText(/Juste un fil conducteur/)).toBeTruthy();
    expect(card().getByRole<HTMLButtonElement>('button', { name: 'Ajouter' }).disabled).toBe(true);

    await user.type(field(), 'Passer le permis{Enter}');
    expect(field().value).toBe('');
    await user.type(field(), 'Aller au Japon');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(titles()).toEqual(['Passer le permis', 'Aller au Japon']));
    // Ready for the next one.
    expect(document.activeElement).toBe(field());
    expect(screen.queryByText(/Juste un fil conducteur/)).toBeNull();
    expect(await repo.listGoals()).toMatchObject([
      { title: 'Passer le permis', year: 2026, space_ids: [], status: 'open', target_date: null },
      { title: 'Aller au Japon', year: 2026 },
    ]);

    // An empty line adds nothing.
    await user.type(field(), '   {Enter}');
    expect(await repo.listGoals()).toHaveLength(2);
  });

  it('come several at once from a pasted list, in the space chosen', async () => {
    const { repo, japanese } = await account();
    const { user } = renderApp(YEAR, repo);
    await findCard();

    await waitFor(() => expect(field()).toBeTruthy());
    await user.selectOptions(
      card().getByRole('combobox', { name: 'Espace de l’objectif ajouté' }),
      'Japonais',
    );
    await user.click(field());
    await user.paste('- Lire un manga\n- [ ] Passer le JLPT N5\n');
    await user.click(card().getByRole('button', { name: 'Ajouter les 2' }));
    await waitFor(() => expect(titles()).toEqual(['Lire un manga', 'Passer le JLPT N5']));
    expect(lineOf('Lire un manga')).toContain('Japonais');
    expect(await repo.listGoals()).toMatchObject([
      { space_ids: [japanese.id] },
      { space_ids: [japanese.id] },
    ]);
    // « Maj + Entrée » goes to the next line.
    await user.type(field(), 'Un{Shift>}{Enter}{/Shift}Deux');
    expect(field().value).toBe('Un\nDeux');
    expect(card().getByRole('button', { name: 'Ajouter les 2' })).toBeTruthy();
  });

  it('give back what was typed when they cannot be added', async () => {
    const { repo } = await account();
    let answers = false;
    const weak: Repo = {
      ...repo,
      createGoals: (input) =>
        answers ? repo.createGoals(input) : Promise.reject(new RepoError('network')),
    };
    const { user } = renderApp(YEAR, weak);
    await findCard();
    await waitFor(() => expect(field()).toBeTruthy());

    await user.type(field(), 'Courir 10 km{Enter}');
    expect(await card().findByText(/Le serveur ne répond pas/)).toBeTruthy();
    expect(field().value).toBe('Courir 10 km');
    expect(titles()).toEqual([]);

    answers = true;
    await user.click(card().getByRole('button', { name: 'Ajouter' }));
    await waitFor(() => expect(titles()).toEqual(['Courir 10 km']));
    expect(screen.queryByText(/Le serveur ne répond pas/)).toBeNull();
    expect(field().value).toBe('');
  });

  it('keep what was typed without a network, even once the app is closed', async () => {
    const { repo } = await account();
    let answers = false;
    const weak: Repo = {
      ...repo,
      createGoals: (input) =>
        answers ? repo.createGoals(input) : Promise.reject(new RepoError('network')),
    };
    const first = renderApp(YEAR, weak);
    await findCard();
    await waitFor(() => expect(field()).toBeTruthy());

    setOnline(false);
    await first.user.type(field(), 'Passer le permis{Enter}');
    // Told at once: nothing waits out of sight.
    expect(await card().findByText(/Le serveur ne répond pas/)).toBeTruthy();
    expect(field().value).toBe('Passer le permis');

    first.unmount();
    setOnline(true);
    answers = true;
    const { user, router } = renderApp(YEAR, weak);
    await findCard();
    await waitFor(() => expect(field().value).toBe('Passer le permis'));
    expect(await repo.listGoals()).toEqual([]);
    // Typed for this year, not for the next one.
    await user.click(screen.getByRole('button', { name: 'Année suivante' }));
    await findCard('Ce que tu aimerais faire en 2027');
    expect(field(2027).value).toBe('');
    await router.navigate(YEAR);
    await findCard();

    await user.type(field(), '{Enter}');
    await waitFor(() => expect(titles()).toEqual(['Passer le permis']));
    await router.navigate('/');
    await router.navigate(YEAR);
    await findCard();
    await waitFor(() => expect(titles()).toEqual(['Passer le permis']));
    expect(field().value).toBe('');
  });

  it('give back the one that failed, whatever becomes of the others', async () => {
    const { repo } = await account();
    const waiting: Array<() => void> = [];
    const slow: Repo = {
      ...repo,
      createGoals: (input) =>
        input.titles[0] === 'Un'
          ? new Promise((_, reject) => waiting.push(() => reject(new RepoError('network'))))
          : repo.createGoals(input),
    };
    const { user, router } = renderApp(YEAR, slow);
    await findCard();
    await waitFor(() => expect(field()).toBeTruthy());

    await user.type(field(), 'Un{Enter}Deux{Enter}Tro');
    await waitFor(() => expect(titles()).toEqual(['Deux']));
    expect(waiting).toHaveLength(1);
    act(() => waiting.pop()?.());
    expect(await card().findByText(/Le serveur ne répond pas/)).toBeTruthy();
    expect(field().value).toBe('Un\nTro');

    // Another year is shown when the answer comes: it is in the field once back.
    await user.clear(field());
    await user.type(field(), 'Un{Enter}');
    await router.navigate('/calendrier?annee=2027');
    await findCard('Ce que tu aimerais faire en 2027');
    await act(async () => {
      waiting.pop()?.();
      await Promise.resolve();
    });
    await router.navigate(YEAR);
    await findCard();
    expect(field().value).toBe('Un');
  });

  it('are ticked once reached, with the day, and can be unticked', async () => {
    const { repo } = await account([
      { title: 'Passer le permis', year: 2026 },
      { title: 'Aller au Japon', year: 2026 },
    ]);
    const { user } = renderApp(YEAR, repo);
    await findCard();
    await waitFor(() => expect(titles()).toHaveLength(2));
    expect(screen.queryByText(/atteint/)).toBeNull();

    await user.click(box('Passer le permis'));
    expect(box('Passer le permis').checked).toBe(true);
    expect(await card().findByText('1 atteint')).toBeTruthy();
    await waitFor(() => expect(lineOf('Passer le permis')).toContain('Atteint aujourd’hui'), SAVE);
    expect((await goalOf(repo, 'Passer le permis'))?.status).toBe('reached');
    // It stays where it was written.
    expect(titles()).toEqual(['Passer le permis', 'Aller au Japon']);

    await user.click(box('Passer le permis'));
    await waitFor(
      async () => expect((await goalOf(repo, 'Passer le permis'))?.status).toBe('open'),
      SAVE,
    );
    expect((await goalOf(repo, 'Passer le permis'))?.year).toBe(2026);
    expect(lineOf('Passer le permis')).not.toContain('Atteint');
    expect(screen.queryByText('1 atteint')).toBeNull();
  });

  it('are ticked and put off without a network, and sent once it is back', async () => {
    const { repo } = await account([
      { title: 'Passer le permis', year: 2026 },
      { title: 'Aller au Japon', year: 2026 },
    ]);
    const { user } = renderApp(YEAR, repo);
    await findCard();
    await waitFor(() => expect(titles()).toHaveLength(2));

    setOnline(false);
    await user.click(box('Passer le permis'));
    expect(lineOf('Passer le permis')).toContain('Atteint');
    expect(card().getByText('Gardé sur cet appareil')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Actions pour « Aller au Japon »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Passer à 2027' }));
    await waitFor(() => expect(titles()).toEqual(['Passer le permis']));
    expect(await repo.listGoals()).toMatchObject([
      { status: 'open', year: 2026 },
      { status: 'open', year: 2026 },
    ]);

    setOnline(true);
    await waitFor(
      async () =>
        expect(await repo.listGoals()).toMatchObject([
          { status: 'reached', year: 2026 },
          { status: 'open', year: 2027 },
        ]),
      SAVE,
    );
    await waitFor(() => expect(screen.queryByText('Gardé sur cet appareil')).toBeNull(), SAVE);
  });

  it('go to the next year without the day they aimed at in this one', async () => {
    const { repo } = await account([
      { title: 'Passer le JLPT N5', year: 2026, target_date: '2026-12-06' },
      { title: 'Aller au Japon', target_date: '2026-10-01' },
    ]);
    const { user } = renderApp(YEAR, repo);
    await findCard();
    // A goal for a day of the year is one of the year.
    await waitFor(() => expect(titles()).toEqual(['Passer le JLPT N5', 'Aller au Japon']));
    expect(lineOf('Passer le JLPT N5')).toContain('Pour le 6 décembre 2026');

    await user.click(screen.getByRole('button', { name: 'Actions pour « Passer le JLPT N5 »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Passer à 2027' }));
    await waitFor(() => expect(titles()).toEqual(['Aller au Japon']));
    await waitFor(
      async () =>
        expect(await goalOf(repo, 'Passer le JLPT N5')).toMatchObject({
          year: 2027,
          target_date: null,
          status: 'open',
        }),
      SAVE,
    );

    await user.click(screen.getByRole('button', { name: 'Année suivante' }));
    const next = 'Ce que tu aimerais faire en 2027';
    await findCard(next);
    expect(titles(next)).toEqual(['Passer le JLPT N5']);
    expect(field(2027)).toBeTruthy();
  });

  it('take up an open goal of no year or of one before, in a click', async () => {
    const { repo } = await account([
      { title: 'Passer le permis', year: 2025, target_date: '2025-06-01', space_ids: ['any'] },
      { title: 'Apprendre à coudre' },
      { title: 'Lire six livres', year: 2025, status: 'abandoned' },
      { title: 'Courir un marathon', year: 2027 },
    ]);
    const { user } = renderApp(YEAR, repo);
    const shown = await findCard();
    await user.click(await shown.findByRole('button', { name: 'Reprendre un objectif (2)' }));
    expect(shown.getByText('Objectif de 2025')).toBeTruthy();
    expect(shown.getByText('Sans année')).toBeTruthy();

    await user.click(shown.getByRole('button', { name: 'Ajouter « Passer le permis » à 2026' }));
    await waitFor(() => expect(titles()).toEqual(['Passer le permis']));
    expect(shown.getByRole('button', { name: 'Reprendre un objectif (1)' })).toBeTruthy();
    await waitFor(
      async () =>
        expect(await goalOf(repo, 'Passer le permis')).toMatchObject({
          year: 2026,
          target_date: null,
        }),
      SAVE,
    );
    await user.click(shown.getByRole('button', { name: 'Ajouter « Apprendre à coudre » à 2026' }));
    await waitFor(() => expect(titles()).toEqual(['Passer le permis', 'Apprendre à coudre']));
    expect(screen.queryByRole('button', { name: /Reprendre un objectif/ })).toBeNull();
  });

  it('go to the trash once confirmed', async () => {
    const { repo } = await account([{ title: 'Passer le permis', year: 2026 }]);
    const { user } = renderApp(YEAR, repo);
    await findCard();
    await user.click(
      await screen.findByRole('button', { name: 'Actions pour « Passer le permis »' }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Mettre à la corbeille' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(await repo.listGoals()).toHaveLength(1);
    await user.click(dialog.getByRole('button', { name: 'Mettre à la corbeille' }));
    expect(await screen.findByText(/Juste un fil conducteur/)).toBeTruthy();
    expect(await repo.listGoals()).toEqual([]);
  });

  it('name the skills that serve them, with how far each is', async () => {
    const { repo, japanese, ids } = await account([{ title: 'Lire un manga', year: 2026 }]);
    const kana = await repo.createSkill({ spaceId: japanese.id, title: 'Hiragana' });
    for (const label of ['あ', 'い', 'う']) await repo.addSkillItem(kana, label);
    const [first] = await repo.listSkillItems(kana);
    await repo.updateSkillItem(first?.id ?? '', { done: true });
    // Nothing to know yet: nothing to count.
    const empty = await repo.createSkill({ spaceId: japanese.id, title: 'Kanji' });
    await repo.linkEntries(ids[0] ?? '', kana, 'related_to');
    await repo.linkEntries(empty, ids[0] ?? '', 'related_to');
    renderApp(YEAR, repo);

    expect(await screen.findByText('Hiragana : 1 sur 3')).toBeTruthy();
    expect(lineOf('Lire un manga')).not.toContain('Kanji');
  });

  it('are shown when an address leads to them, past the months', async () => {
    const { repo } = await account([{ title: 'Passer le permis', year: 2026 }]);
    const scrolled: string[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      scrolled.push(this.id);
    });
    const { user, router } = renderApp(YEAR, repo);
    await findCard();
    await waitFor(() => expect(titles()).toHaveLength(1));
    expect(scrolled).not.toContain('objectifs');
    await user.click(screen.getByRole('button', { name: 'Objectifs' }));
    expect(scrolled).toEqual(['objectifs']);

    // From the dashboard of the journal, or the page of a goal.
    await router.navigate('/');
    await router.navigate(`${YEAR}#objectifs`);
    await findCard();
    await waitFor(() => expect(scrolled).toEqual(['objectifs', 'objectifs']));
  });
});

describe('a year gone by', () => {
  const PAST = 'Ce que tu voulais faire en 2025';

  it('shows what it held, without a field to add more', async () => {
    const { repo } = await account([
      { title: 'Passer le permis', year: 2025 },
      { title: 'Lire six livres', year: 2025, status: 'abandoned' },
      { title: 'Aller au Japon', year: 2025, status: 'reached' },
      { title: 'Apprendre à coudre' },
    ]);
    const { user } = renderApp('/calendrier?annee=2025', repo);
    await findCard(PAST);
    await waitFor(() =>
      expect(titles(PAST)).toEqual(['Passer le permis', 'Aller au Japon', 'Lire six livres']),
    );
    expect(lineOf('Lire six livres')).toContain('Abandonné');
    expect(box('Lire six livres').checked).toBe(false);
    // Reached in another year: the day is told with that one.
    expect(lineOf('Aller au Japon')).toBe('Aller au JaponAtteint');
    expect(card(PAST).queryByRole('textbox')).toBeNull();
    expect(card(PAST).queryByRole('button', { name: /Reprendre/ })).toBeNull();
    // What is left is not counted.
    expect(card(PAST).getByText('1 atteint')).toBeTruthy();

    // One not reached goes to this year, not to the next of a year gone.
    await user.click(screen.getByRole('button', { name: 'Actions pour « Passer le permis »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Passer à 2026' }));
    await waitFor(
      async () => expect((await goalOf(repo, 'Passer le permis'))?.year).toBe(2026),
      SAVE,
    );
    // One reached or given up has nowhere to go.
    await user.click(screen.getByRole('button', { name: 'Actions pour « Aller au Japon »' }));
    await screen.findByRole('menuitem', { name: 'Mettre à la corbeille' });
    expect(screen.queryByRole('menuitem', { name: /Passer à/ })).toBeNull();
  });

  it('says nothing of goals when it had none', async () => {
    const { repo } = await account([{ title: 'Passer le permis', year: 2026 }]);
    renderApp('/calendrier?annee=2025', repo);
    expect(await screen.findByText('Rien de noté cette année-là.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: PAST })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Objectifs' })).toBeNull();
  });
});

describe('a goal reached in a year', () => {
  it('is shown there whatever year it was for, and not told twice by the recap', async () => {
    const { repo, ids, japanese } = await account([
      { title: 'Passer le permis', year: 2025 },
      { title: 'Lire un manga', year: 2026 },
    ]);
    const capture = await repo.createCapture('Lu.');
    await repo.fileCaptureWithAi({
      captureId: capture.id,
      rawText: 'Lu.',
      session: {
        space_id: japanese.id,
        date: '2026-12-12',
        duration_min: 30,
        content: { type: 'doc', content: [] },
        content_text: 'Lu.',
      },
      proposals: [],
    });
    await repo.updateEntry(ids[0] ?? '', { fields: { status: 'reached', year: 2025 } });
    const { router } = renderApp(YEAR, repo);
    await findCard();
    await waitFor(() => expect(titles()).toEqual(['Lire un manga', 'Passer le permis']));
    expect(lineOf('Passer le permis')).toMatch(/Atteint .*Objectif de 2025/);

    const recap = within(await screen.findByRole('region', { name: 'Récap de l’année' }));
    expect(recap.queryByRole('region', { name: 'Objectifs atteints' })).toBeNull();
    await router.navigate('/calendrier?mois=2026-12');
    const month = within(await screen.findByRole('region', { name: 'Récap du mois' }));
    expect(await month.findByRole('region', { name: 'Objectifs atteints' })).toBeTruthy();
  });
});

describe('a goal elsewhere in the app', () => {
  it('is for this year when it is made in a space, unless unchecked', async () => {
    const { repo, japanese } = await account([{ title: 'Lire un menu', year: 2026 }]);
    await repo.setEntrySpaces((await goalOf(repo, 'Lire un menu'))?.id ?? '', [japanese.id]);
    const { user } = renderApp(`/espaces/${japanese.id}`, repo);

    const list = within(await screen.findByRole('region', { name: 'Objectifs' }));
    expect(list.getByText('Pour 2026')).toBeTruthy();
    await user.click(list.getByRole('button', { name: /Nouvel objectif/ }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Nouvel objectif' }));
    expect(dialog.getByText(/aussi dans le calendrier, à l’année 2026/)).toBeTruthy();
    await user.type(dialog.getByLabelText('Nom'), 'Un jour peut-être');
    const year = dialog.getByRole<HTMLInputElement>('checkbox', { name: 'Pour 2026' });
    expect(year.checked).toBe(true);
    await user.click(year);
    await user.click(dialog.getByRole('button', { name: 'Créer' }));
    await waitFor(async () =>
      expect(await goalOf(repo, 'Un jour peut-être')).toMatchObject({
        year: null,
        space_ids: [japanese.id],
      }),
    );
  });

  it('comes first in its space while it is open', async () => {
    const { repo, japanese } = await account([
      { title: 'Lire un manga', status: 'reached', space_ids: ['any'] },
      { title: 'Lire un roman', status: 'abandoned', space_ids: ['any'] },
      { title: 'Lire un menu', space_ids: ['any'] },
    ]);
    renderApp(`/espaces/${japanese.id}`, repo);
    const list = within(await screen.findByRole('region', { name: 'Objectifs' }));
    await waitFor(() =>
      expect(list.getAllByRole('link').map((link) => link.textContent)).toEqual([
        'Lire un menuOuvert',
        'Lire un mangaAtteint',
        'Lire un romanAbandonné',
      ]),
    );
  });

  it('may leave its last space, and goes back to its year from the trash', async () => {
    const { repo, ids, japanese } = await account([
      { title: 'Passer le permis', year: 2026, space_ids: ['any'] },
    ]);
    const { user, router } = renderApp(`/fiches/${ids[0]}`, repo);

    const year = await screen.findByRole('link', { name: 'Les objectifs de 2026' });
    expect(year.getAttribute('href')).toBe('/calendrier?annee=2026#objectifs');

    await user.click(screen.getByRole('button', { name: 'Espaces' }));
    const space = await screen.findByRole('menuitemcheckbox', { name: 'Japonais' });
    expect(space.getAttribute('aria-disabled')).toBeNull();
    await user.click(space);
    await waitFor(async () =>
      expect((await goalOf(repo, 'Passer le permis'))?.space_ids).toEqual([]),
    );
    expect(japanese.id).toBeTruthy();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mettre à la corbeille' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Mettre à la corbeille' }));
    await findCard();
    expect(router.state.location.search + router.state.location.hash).toBe('?annee=2026#objectifs');
  });
});

describe('which goals a year shows', () => {
  const goal = (id: string, fields: Partial<GoalSummary> = {}): GoalSummary => ({
    id,
    title: id,
    space_ids: [],
    status: 'open',
    year: null,
    target_date: null,
    created_at: '2026-01-01T00:00:00Z',
    ...fields,
  });
  const ids = (goals: GoalSummary[]) => goals.map((one) => one.id);

  it('its own, then those reached in it, then those given up', () => {
    const goals = [
      goal('given up', { year: 2027, status: 'abandoned' }),
      goal('reached before', { year: 2026, status: 'reached' }),
      goal('for a day', { target_date: '2027-03-01' }),
      goal('of no year', { status: 'reached' }),
      goal('own, reached', { year: 2027, status: 'reached' }),
      goal('someday'),
      // Ticked, then unticked: nothing was reached.
      goal('open again', { year: 2026 }),
    ];
    const reached = new Map([
      ['of no year', '2027-02-01'],
      ['own, reached', '2027-02-02'],
      ['open again', '2027-02-03'],
    ]);
    expect(ids(goalsOfYear(goals, 2027, reached))).toEqual([
      'for a day',
      'own, reached',
      'of no year',
      'given up',
    ]);
    expect(ids(goalsOfYear(goals, 2026, new Map()))).toEqual(['reached before', 'open again']);
  });

  it('can take up the open ones of no year or of one before', () => {
    const goals = [
      goal('someday'),
      goal('before', { year: 2025 }),
      goal('before, for a day', { target_date: '2026-06-01' }),
      goal('this year', { year: 2027 }),
      goal('later', { year: 2028 }),
      goal('reached', { year: 2025, status: 'reached' }),
      goal('given up', { status: 'abandoned' }),
    ];
    expect(ids(goalsToTakeUp(goals, 2027))).toEqual(['someday', 'before', 'before, for a day']);
  });
});
