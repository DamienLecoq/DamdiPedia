import { textToDoc, type FieldDef } from '@damdipedia/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepDay } from '../src/calendar/kept-days';
import type { MemoryRepo } from '../src/data/memory-repo';
import { RepoError, type Repo } from '../src/data/repo';
import { localDay } from '../src/lib/dates';
import { newRepo, renderApp } from './render';

/** The calendar of days (step 14). */

const SAVE = { timeout: 3000 };
/** The account of renderApp. */
const USER = 'user-a';
/** The clock of the in-memory repo starts the day before. */
const DAY = '2026-12-14';

function setOnline(value: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);
  act(() => {
    window.dispatchEvent(new Event(value ? 'online' : 'offline'));
  });
}

// The day these tests happen on: a day of another year is written with its year.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T12:00:00') });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  window.dispatchEvent(new Event('online'));
});

const FIELDS: FieldDef[] = [
  {
    key: 'statut',
    label: 'Statut',
    kind: 'status',
    options: [
      { value: 'a_apprendre', label: 'À apprendre' },
      { value: 'appris', label: 'Appris' },
    ],
  },
  { key: 'heures', label: 'Heures', kind: 'duration' },
  { key: 'jouee', label: 'Jouée en entier', kind: 'checkbox' },
];

async function session(
  repo: MemoryRepo,
  spaceId: string,
  date: string,
  text: string,
  minutes: number | null,
) {
  const capture = await repo.createCapture(text);
  return repo.fileCaptureWithAi({
    captureId: capture.id,
    rawText: text,
    session: {
      space_id: spaceId,
      date,
      duration_min: minutes,
      content: textToDoc(text),
      content_text: text,
    },
    proposals: [],
  });
}

/** Two sessions on the 14th and one on the 3rd, a song learnt, a skill worked on, a goal reached. */
async function account() {
  const repo = newRepo();
  const guitar = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
  const japanese = await repo.createSpace({ name: 'Japonais', color: 'blue', description: null });
  const song = await repo.createType({ name: 'Morceau', icon: 'music', fields: FIELDS });
  const wonderwall = await repo.createEntry({
    typeId: song.id,
    spaceIds: [guitar.id],
    title: 'Wonderwall',
  });
  await repo.updateEntry(wonderwall, { fields: { statut: 'a_apprendre', heures: 60 } });

  repo.passTime(24 * 60 * 60_000);
  await session(repo, guitar.id, DAY, 'Wonderwall en entier, capo 2.', 45);
  await session(repo, japanese.id, DAY, 'Les cinq premiers hiragana.', 30);
  await session(repo, guitar.id, '2026-12-03', 'Changements d’accords.', 20);
  await repo.updateEntry(wonderwall, { fields: { statut: 'appris', heures: 105, jouee: true } });
  const creep = await repo.createEntry({
    typeId: song.id,
    spaceIds: [guitar.id],
    title: 'Creep',
  });
  await repo.updateEntry(creep, { fields: { heures: 10, jouee: true } });
  const kana = await repo.createSkill({ spaceId: japanese.id, title: 'Hiragana' });
  for (const label of ['あ', 'い']) {
    await repo.updateSkillItem((await repo.addSkillItem(kana, label)).id, { done: true });
  }
  const goal = await repo.createGoal({ spaceId: guitar.id, title: 'Jouer un morceau entier' });
  await repo.updateEntry(goal, { fields: { status: 'reached' } });
  return { repo, japanese, wonderwall, kana };
}

const dayPanel = () => within(screen.getByRole('region', { name: 'Le jour choisi' }));
const recap = (name = 'Récap du mois') => within(screen.getByRole('region', { name }));
const month = () => within(screen.getByRole('region', { name: 'Décembre 2026' }));
/** A part of a recap, as its lines read. */
const linesOf = (within_: ReturnType<typeof recap>, name: string) =>
  within(within_.getByRole('region', { name }))
    .getAllByRole('listitem')
    .map((item) => item.textContent);
const cell = (name: string | RegExp) => month().getByRole('button', { name });
const notesOf = async (repo: Repo) => (await repo.readDays('2026-12-01', '2026-12-31')).notes;

describe('the calendar of days', () => {
  it('shows what each day of the month held, and the recap of the day chosen', async () => {
    const { repo, japanese, wonderwall, kana } = await account();
    await repo.saveDayNote('2026-12-03', { rating: 5, note: 'Enfin fluide !' });
    renderApp(`/calendrier?jour=${DAY}`, repo);

    const chosen = await screen.findByRole('button', {
      name: 'Lundi 14 décembre, 2 séances, 8 avancées',
    });
    expect(chosen.getAttribute('aria-pressed')).toBe('true');
    expect(cell('Jeudi 3 décembre, 5 étoiles sur 5, un mot, 1 séance')).toBeTruthy();
    // The first number of an entry is no step forward: nothing on the day before.
    expect(cell('Dimanche 13 décembre').getAttribute('aria-pressed')).toBe('false');
    const total = screen.getByRole('heading', { name: 'Décembre 2026' }).parentElement;
    expect(total?.textContent).toContain('3 séances · 1 h 35 · 8 avancées · 5 ★ en moyenne');

    const panel = dayPanel();
    expect(panel.getByRole('heading', { name: 'Lundi 14 décembre' })).toBeTruthy();
    expect(panel.getByText('2 séances · 1 h 15 · 8 avancées')).toBeTruthy();
    expect(panel.getByRole('link', { name: /Guitare.*45 min.*Wonderwall en entier/ })).toBeTruthy();
    expect(panel.getByRole('link', { name: /Japonais.*30 min.*hiragana/ })).toBeTruthy();

    // The goal first, then what was learned, then the entries; each opens where it lives.
    const progress = panel.getByRole('region', { name: 'Ce qui a avancé' });
    expect(
      within(progress)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Jouer un morceau entier', 'Hiragana', 'Wonderwall', 'Creep']);
    expect(within(progress).getByText('Objectif atteint')).toBeTruthy();
    expect(within(progress).getByText('Niveau : Pas commencé → En cours')).toBeTruthy();
    expect(within(progress).getByText('✓ あ, い')).toBeTruthy();
    expect(
      within(progress).getByText('Statut : Appris · Heures : 1 h → 1 h 45 · Jouée en entier'),
    ).toBeTruthy();
    expect(within(progress).getByText('Jouée en entier · nouvelle fiche')).toBeTruthy();
    const hrefOf = (name: string) =>
      within(progress).getByRole('link', { name }).getAttribute('href');
    expect(hrefOf('Hiragana')).toBe(`/espaces/${japanese.id}?competence=${kana}`);
    expect(hrefOf('Wonderwall')).toBe(`/fiches/${wonderwall}`);
    expect(panel.queryByRole('region', { name: 'Fiches ajoutées' })).toBeNull();
  });

  it('keeps the mark and the words of a day as they change, and takes the mark back', async () => {
    const { repo } = await account();
    const { user } = renderApp(`/calendrier?jour=${DAY}`, repo);
    await screen.findByRole('radio', { name: '4 étoiles sur 5' });

    await user.click(dayPanel().getByRole('radio', { name: '4 étoiles sur 5' }));
    await user.type(dayPanel().getByLabelText('Un mot sur cette journée'), 'Bonne journée.');
    expect(dayPanel().getByText('Enregistrement…')).toBeTruthy();
    // The month shows them at once.
    expect(cell(/^Lundi 14 décembre, 4 étoiles sur 5, un mot, 2 séances/)).toBeTruthy();
    expect(await dayPanel().findByText('Enregistré', {}, SAVE)).toBeTruthy();
    expect(await notesOf(repo)).toEqual([{ day: DAY, rating: 4, note: 'Bonne journée.' }]);

    // Another day has its own; coming back finds them.
    await user.click(cell('Mardi 15 décembre'));
    expect(dayPanel().getByLabelText<HTMLTextAreaElement>('Un mot sur cette journée').value).toBe(
      '',
    );
    expect(dayPanel().getByText('Rien de noté ce jour-là.')).toBeTruthy();
    await user.click(cell(/^Lundi 14 décembre/));
    expect(dayPanel().getByDisplayValue('Bonne journée.')).toBeTruthy();
    expect(
      dayPanel().getByRole<HTMLInputElement>('radio', { name: '4 étoiles sur 5' }).checked,
    ).toBe(true);

    await user.click(dayPanel().getByRole('button', { name: 'Retirer la note' }));
    expect(await dayPanel().findByText('Enregistré', {}, SAVE)).toBeTruthy();
    expect(await notesOf(repo)).toEqual([{ day: DAY, rating: null, note: 'Bonne journée.' }]);
    expect(dayPanel().queryByRole('button', { name: 'Retirer la note' })).toBeNull();
  });

  it('keeps them on this device without a network, and sends them once it is back', async () => {
    const { repo } = await account();
    const { user, router } = renderApp(`/calendrier?jour=${DAY}`, repo);
    await screen.findByRole('radio', { name: '3 étoiles sur 5' });

    setOnline(false);
    await user.click(dayPanel().getByRole('radio', { name: '3 étoiles sur 5' }));
    expect(dayPanel().getByText('Gardé sur cet appareil')).toBeTruthy();
    expect(await notesOf(repo)).toEqual([]);

    // Sent from any page.
    await router.navigate('/journal');
    setOnline(true);
    await waitFor(
      async () => expect(await notesOf(repo)).toEqual([{ day: DAY, rating: 3, note: '' }]),
      SAVE,
    );
    expect(localStorage.getItem(`damdipedia:kept-days:${USER}`)).toBeNull();
  });

  it('tries again when a sending fails, what changed meanwhile included', async () => {
    const { repo } = await account();
    let answers = false;
    const weak: Repo = {
      ...repo,
      saveDayNote: (day, patch) =>
        answers ? repo.saveDayNote(day, patch) : Promise.reject(new RepoError('network')),
    };
    // Kept by an earlier visit.
    keepDay(USER, DAY, { note: 'Bonne' });
    const { user } = renderApp(`/calendrier?jour=${DAY}`, weak);

    const words = await screen.findByLabelText<HTMLTextAreaElement>('Un mot sur cette journée');
    expect(words.value).toBe('Bonne');
    expect(await dayPanel().findByText('Gardé sur cet appareil', {}, SAVE)).toBeTruthy();
    answers = true;
    await user.type(words, ' journée');
    expect(await dayPanel().findByText('Enregistré', {}, SAVE)).toBeTruthy();
    expect(await notesOf(repo)).toEqual([{ day: DAY, rating: null, note: 'Bonne journée' }]);
  });

  it('keeps a mark given while the days were being read again', async () => {
    const { repo } = await account();
    let hold: Promise<void> | null = null;
    const slow: Repo = {
      ...repo,
      async readDays(from, to, options) {
        const read = await repo.readDays(from, to, options);
        // The answer was made before the mark, and comes after it.
        await hold;
        return read;
      },
    };
    const { user, queryClient } = renderApp(`/calendrier?jour=${DAY}`, slow);
    await screen.findByRole('radio', { name: '5 étoiles sur 5' });

    let release = () => {};
    hold = new Promise((resolve) => (release = resolve));
    act(() => void queryClient.invalidateQueries({ queryKey: ['days'] }));
    await user.click(dayPanel().getByRole('radio', { name: '5 étoiles sur 5' }));
    await waitFor(async () => expect(await notesOf(repo)).toHaveLength(1), SAVE);
    await act(async () => {
      hold = null;
      release();
      await Promise.resolve();
    });
    expect(await dayPanel().findByText('Enregistré', {}, SAVE)).toBeTruthy();
    expect(
      dayPanel().getByRole<HTMLInputElement>('radio', { name: '5 étoiles sur 5' }).checked,
    ).toBe(true);
  });

  it('goes from month to month and from day to day, in the address', async () => {
    const { repo } = await account();
    const { user, router } = renderApp(`/calendrier?jour=${DAY}`, repo);
    const at = () => router.state.location.search;
    await screen.findByRole('heading', { name: 'Décembre 2026' });

    // A day of the next month, on the last week: the month follows.
    await user.click(cell('Vendredi 1er janvier 2027'));
    expect(screen.getByRole('heading', { name: 'Janvier 2027' })).toBeTruthy();
    expect(at()).toBe('?jour=2027-01-01');

    await user.click(screen.getByRole('button', { name: 'Mois suivant' }));
    expect(screen.getByRole('heading', { name: 'Février 2027' })).toBeTruthy();
    expect(at()).toBe('?mois=2027-02');
    expect(await screen.findByText('Rien de noté ce mois-là.')).toBeTruthy();
    expect(
      recap().getByText('Choisis un jour pour voir ce qu’il contient et lui donner une note.'),
    ).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Aujourd’hui' }));
    expect(at()).toBe('');
    const today = screen
      .getAllByRole('button')
      .find((button) => button.getAttribute('aria-current') === 'date');
    expect(today?.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Aujourd’hui' })).toBeNull();
  });

  it('sums up the month when no day is chosen, and leads to its best days', async () => {
    const { repo, japanese } = await account();
    await repo.saveDayNote('2026-12-03', { rating: 5, note: 'Enfin fluide !' });
    await repo.saveDayNote('2026-12-05', { rating: 2, note: 'Fatigué.' });
    await repo.saveDayNote(DAY, { rating: 4 });
    // Before the month, on its first week.
    await repo.saveDayNote('2026-11-30', { rating: 5 });
    const { user, router } = renderApp(`/calendrier?jour=${DAY}`, repo);

    await dayPanel().findByRole('heading', { name: 'Lundi 14 décembre' });
    await user.click(dayPanel().getByRole('button', { name: 'Récap du mois' }));
    expect(router.state.location.search).toBe('?mois=2026-12');

    expect(linesOf(recap(), 'Temps par espace')).toEqual([
      'Guitare1 h 05 · 2 séances',
      'Japonais30 min · 1 séance',
    ]);
    expect(recap().getByRole('link', { name: 'Japonais' }).getAttribute('href')).toBe(
      `/espaces/${japanese.id}`,
    );
    expect(linesOf(recap(), 'Objectifs atteints')).toEqual([
      'Jouer un morceau entierLundi 14 décembre',
    ]);
    expect(linesOf(recap(), 'Compétences')).toEqual([
      'HiraganaNiveau : Pas commencé → En cours · 2 choses apprises',
    ]);
    expect(linesOf(recap(), 'Fiches qui ont avancé')).toEqual([
      'Morceau · Jouée en entier (2)Wonderwall, Creep',
      'Morceau · ApprisWonderwall',
      'WonderwallHeures : 1 h → 1 h 45',
    ]);
    // Marked 4 or 5, as they came; a day of another month is not of this one.
    expect(linesOf(recap(), 'Meilleures journées')).toEqual([
      'Jeudi 3 décembre★★★★★Enfin fluide !',
      'Lundi 14 décembre★★★★',
    ]);

    await user.click(recap().getByRole('button', { name: /^Jeudi 3 décembre/ }));
    expect(router.state.location.search).toBe('?jour=2026-12-03');
    expect(dayPanel().getByDisplayValue('Enfin fluide !')).toBeTruthy();
  });

  it('shows a year in one screen, with its recap; a month and a day open from it', async () => {
    const { repo } = await account();
    await repo.saveDayNote('2026-12-03', { rating: 5, note: 'Enfin fluide !' });
    await repo.saveDayNote('2026-03-08', { rating: 4 });
    const { user, router } = renderApp(`/calendrier?jour=${DAY}`, repo);
    const at = () => router.state.location.search;

    await user.click(await screen.findByRole('button', { name: 'Année' }));
    expect(at()).toBe('?annee=2026');
    const year = within(screen.getByRole('region', { name: '2026' }));
    expect(
      await year.findByRole('button', {
        name: 'Décembre 2026, 3 séances, 5 étoiles sur 5 en moyenne',
      }),
    ).toBeTruthy();
    expect(
      year.getByRole('button', { name: 'Mars 2026, 4 étoiles sur 5 en moyenne' }),
    ).toBeTruthy();
    expect(year.getByRole('button', { name: 'Juin 2026' })).toBeTruthy();
    expect(year.getByRole('heading', { name: '2026' }).parentElement?.textContent).toContain(
      '3 séances · 1 h 35 · 8 avancées · 4,5 ★ en moyenne',
    );
    expect(linesOf(recap('Récap de l’année'), 'Meilleures journées')).toEqual([
      'Dimanche 8 mars★★★★',
      'Jeudi 3 décembre★★★★★Enfin fluide !',
    ]);

    // A day under the mouse says what it held, and opens; under a finger, its month does.
    const cellOf = (day: string) => {
      const found = document.querySelector<HTMLElement>(`[data-day="${day}"]`);
      if (!found) throw new Error(`No day ${day}`);
      return found;
    };
    expect(cellOf(DAY).title).toBe('Lundi 14 décembre, 2 séances, 8 avancées');
    await user.click(cellOf(DAY));
    expect(at()).toBe(`?jour=${DAY}`);
    await user.click(screen.getByRole('button', { name: 'Année' }));
    fireEvent(
      cellOf(DAY),
      Object.assign(new MouseEvent('click', { bubbles: true }), { pointerType: 'touch' }),
    );
    expect(at()).toBe('?mois=2026-12');
    expect(recap().getByRole('region', { name: 'Temps par espace' })).toBeTruthy();

    // The month by its name, from the keyboard as well.
    await user.click(screen.getByRole('button', { name: 'Année' }));
    screen.getByRole('button', { name: /^Mars 2026/ }).focus();
    await user.keyboard('{Enter}');
    expect(at()).toBe('?mois=2026-03');
  });

  it('goes from year to year; one without anything says so', async () => {
    const { repo } = await account();
    const { user, router } = renderApp('/calendrier?annee=2026', repo);
    const at = () => router.state.location.search;
    await screen.findByRole('region', { name: 'Récap de l’année' });

    await user.click(screen.getByRole('button', { name: 'Année précédente' }));
    expect(at()).toBe('?annee=2025');
    expect(await screen.findByText('Rien de noté cette année-là.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Récap de l’année' })).toBeNull();

    // Back to the months: the last one of a year gone.
    await user.click(screen.getByRole('button', { name: 'Mois' }));
    expect(at()).toBe('?mois=2025-12');
    expect(screen.getByRole('heading', { name: 'Décembre 2025' })).toBeTruthy();
  });

  it('names the first entries that reached the same state, the others on demand', async () => {
    const repo = newRepo();
    const games = await repo.createSpace({ name: 'Jeux', color: 'lime', description: null });
    const game = await repo.createType({ name: 'Jeu', icon: 'gamepad-2', fields: FIELDS });
    for (let index = 1; index <= 9; index += 1) {
      const id = await repo.createEntry({
        typeId: game.id,
        spaceIds: [games.id],
        title: `Jeu ${index}`,
      });
      await repo.updateEntry(id, { fields: { statut: 'appris' } });
    }
    const { user } = renderApp('/calendrier?mois=2026-12', repo);
    const states = within(await screen.findByRole('region', { name: 'Fiches qui ont avancé' }));
    expect(states.getByText('Jeu · Appris').textContent).toBe('Jeu · Appris (9)');
    expect(states.getAllByRole('link')).toHaveLength(5);
    await user.click(states.getByRole('button', { name: 'et 4 autres' }));
    expect(states.getAllByRole('link')).toHaveLength(9);
  });

  it('opens from the menu; an address that means nothing shows this month', async () => {
    const { repo } = await account();
    const { user, router } = renderApp('/journal', repo);
    const nav = within(screen.getByRole('navigation', { name: 'Navigation principale' }));
    await user.click(nav.getByRole('link', { name: 'Calendrier' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Calendrier' })).toBeTruthy();

    await router.navigate('/calendrier?jour=2026-02-31');
    await waitFor(() =>
      expect(document.querySelector('[aria-current="date"]')?.getAttribute('aria-pressed')).toBe(
        'true',
      ),
    );
  });

  it('gives no mark to a day that is not there yet', async () => {
    const tomorrow = localDay(new Date(Date.now() + 86_400_000));
    renderApp(`/calendrier?jour=${tomorrow}`);
    expect(await screen.findByText('Ce jour n’est pas encore là.')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByText('Rien de noté ce jour-là.')).toBeNull();
  });

  it('lists the first entries added in a day, the others on demand', async () => {
    const repo = newRepo();
    const games = await repo.createSpace({ name: 'Jeux', color: 'lime', description: null });
    const game = await repo.createType({ name: 'Jeu', icon: 'gamepad-2', fields: [] });
    for (let index = 1; index <= 8; index += 1) {
      await repo.createEntry({ typeId: game.id, spaceIds: [games.id], title: `Jeu ${index}` });
    }
    const { user } = renderApp('/calendrier?jour=2026-12-13', repo);
    const added = within(await screen.findByRole('region', { name: 'Fiches ajoutées' }));
    expect(added.getAllByRole('link')).toHaveLength(5);
    await user.click(added.getByRole('button', { name: 'Afficher les 3 autres' }));
    expect(added.getAllByRole('link')).toHaveLength(8);
    expect(added.queryByRole('button')).toBeNull();
  });

  it('says it when the days cannot be read, and reads them again on demand', async () => {
    const { repo } = await account();
    let answers = false;
    const down: Repo = {
      ...repo,
      readDays: (...args) =>
        answers ? repo.readDays(...args) : Promise.reject(new RepoError('network')),
    };
    const { user } = renderApp(`/calendrier?jour=${DAY}`, down);
    const alert = within(await screen.findByRole('alert'));
    expect(screen.queryByRole('radio')).toBeNull();
    answers = true;
    await user.click(alert.getByRole('button', { name: 'Réessayer' }));
    expect(await dayPanel().findByText('2 séances · 1 h 15 · 8 avancées')).toBeTruthy();
  });
});
