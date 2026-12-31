import { EMPTY_VIEW_CONFIG, type FieldDef } from '@damdipedia/shared';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RepoError, type Repo } from '../src/data/repo';
import { localDay } from '../src/lib/dates';
import { keptEditsText } from '../src/texts/entries';
import { newRepo, renderApp, setOnline } from './render';

/** Checking, choosing a level and moving cards without a network (step 13, lot 2). */

const SAVE = { timeout: 3000 };
const KEPT = 'Gardé sur cet appareil';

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

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.dispatchEvent(new Event('online'));
});

async function japanese(labels: string[]) {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Japonais', color: 'pink', description: null });
  const skill = await repo.createSkill({ spaceId: space.id, title: 'Hiragana' });
  for (const label of labels) await repo.addSkillItem(skill, label);
  return { repo, space, skill, url: `/espaces/${space.id}?competence=${skill}` };
}

async function games(layout: 'board' | 'tierlist') {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Jeux', color: 'green', description: null });
  const game = await repo.createType({ name: 'Jeu', icon: 'gamepad-2', fields: [STATUS, NOTE] });
  const add = async (title: string, fields: Record<string, unknown>) => {
    const id = await repo.createEntry({ typeId: game.id, spaceIds: [space.id], title });
    await repo.updateEntry(id, { fields });
    return id;
  };
  const hades = await add('Hades', { statut: 'en_cours' });
  const celeste = await add('Celeste', { statut: 'backlog' });
  const view = await repo.createView({
    spaceId: space.id,
    typeId: game.id,
    name: 'Mes jeux',
    layout,
    config: { ...EMPTY_VIEW_CONFIG, group_by: layout === 'board' ? 'statut' : null },
  });
  return { repo, view, hades, celeste, url: `/espaces/${space.id}?vue=${view.id}` };
}

/** The base cannot be reached, though the device says it has a network. */
function unreachable(repo: Repo): Repo {
  const fail = () => Promise.reject(new RepoError('network'));
  return { ...repo, applyKeptEdit: fail, applyKeptChanges: fail };
}

function titlesIn(region: HTMLElement) {
  return within(region)
    .queryAllByRole('link')
    .map((link) => link.textContent);
}

/** Every text `element` shows, as it changes. */
function textsOf(element: HTMLElement) {
  const texts: string[] = [];
  const watch = new MutationObserver(() => {
    const text = element.textContent ?? '';
    if (texts.at(-1) !== text) texts.push(text);
  });
  watch.observe(element, { characterData: true, childList: true, subtree: true });
  return texts;
}

describe('the things to know and the level of a skill', () => {
  it('checks them without a network, then sends them once it is back', async () => {
    const { repo, url, skill } = await japanese(['あ', 'い', 'う']);
    const { user } = renderApp(url, repo);
    const panel = await screen.findByRole('complementary', { name: 'Hiragana' });
    const box = (label: string) => within(panel).getByLabelText<HTMLInputElement>(label);
    await within(panel).findByLabelText('う');

    setOnline(false);
    await user.click(box('あ'));
    await user.click(box('い'));
    await user.click(box('い'));
    expect([box('あ').checked, box('い').checked]).toEqual([true, false]);
    expect(within(panel).getByText('1 sur 3 choses à savoir')).toBeTruthy();
    expect(within(panel).getByText(KEPT)).toBeTruthy();
    expect(
      screen.getByText(
        '« Hiragana » modifiée sur cet appareil : elle partira au retour du réseau.',
      ),
    ).toBeTruthy();
    expect((await repo.listSkillItems(skill)).some((item) => item.done)).toBe(false);

    setOnline(true);
    await waitFor(async () =>
      expect((await repo.listSkillItems(skill)).map((item) => item.done)).toEqual([
        true,
        false,
        false,
      ]),
    );
    await waitFor(() => expect(screen.queryByText(KEPT)).toBeNull());
    expect(screen.queryByText(/modifiée sur cet appareil/)).toBeNull();
    // The rule of its type ran at the sending: the skill is started.
    expect((await within(panel).findAllByText('En cours')).length).toBeGreaterThan(0);
    expect(within(panel).getByText('1 sur 3 choses à savoir')).toBeTruthy();
    expect(box('あ').checked).toBe(true);
  });

  it('shows them at once with a network, and never goes back while they are sent', async () => {
    const { repo, url, skill } = await japanese(['あ', 'い']);
    const { user, queryClient } = renderApp(url, repo);
    const panel = await screen.findByRole('complementary', { name: 'Hiragana' });
    const count = textsOf(within(panel).getByText('0 sur 2 choses à savoir'));

    await user.click(await within(panel).findByLabelText('あ'));
    await waitFor(async () => expect((await repo.listSkillItems(skill))[0]?.done).toBe(true));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    await user.click(within(panel).getByLabelText('い'));
    await waitFor(async () => expect((await repo.listSkillItems(skill))[1]?.done).toBe(true));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(count).toEqual(['1 sur 2 choses à savoir', '2 sur 2 choses à savoir']);
    expect(screen.queryByText(KEPT)).toBeNull();
  });

  it('follows what another window of the app sent, without going back', async () => {
    const { repo, url, skill } = await japanese(['あ', 'い']);
    const { user, queryClient } = renderApp(url, unreachable(repo));
    const panel = await screen.findByRole('complementary', { name: 'Hiragana' });
    await user.click(await within(panel).findByLabelText('あ'));
    await user.click(within(panel).getByRole('button', { name: 'Niveau' }));
    await user.click(within(panel).getByRole('radio', { name: 'À l’aise' }));
    expect(await within(panel).findByText(KEPT)).toBeTruthy();
    const count = textsOf(within(panel).getByText('1 sur 2 choses à savoir'));
    const level = textsOf(within(panel).getByText('À l’aise', { selector: 'p' }));

    // The other window: the base has it, then the lists of this browser are emptied.
    const [item] = await repo.listSkillItems(skill);
    await repo.updateSkillItem(item?.id ?? '', { done: true });
    await repo.updateEntry(skill, { fields: { level: 3, level_set_at: localDay() } });
    for (const key of ['damdipedia:kept-edits:user-a', 'damdipedia:kept-changes:user-a']) {
      const oldValue = localStorage.getItem(key);
      expect(oldValue).not.toBeNull();
      localStorage.removeItem(key);
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue: null }));
      });
    }
    expect(within(panel).queryByText(KEPT)).toBeNull();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect([count, level]).toEqual([[], []]);
    expect(within(panel).getByRole('radio', { name: 'À l’aise', checked: true })).toBeTruthy();
  });

  it('keeps the level chosen, on the day it was', async () => {
    const { repo, url, skill } = await japanese(['あ']);
    const { user } = renderApp(url, repo);
    const panel = await screen.findByRole('complementary', { name: 'Hiragana' });
    await user.click(await within(panel).findByRole('button', { name: 'Niveau' }));

    setOnline(false);
    await user.click(within(panel).getByRole('radio', { name: 'À l’aise' }));
    expect(within(panel).getByRole('radio', { name: 'À l’aise', checked: true })).toBeTruthy();
    expect(within(panel).getByText(KEPT)).toBeTruthy();
    expect((await repo.listSkills())[0]?.level).toBe(0);

    setOnline(true);
    await waitFor(async () =>
      expect((await repo.getEntry(skill))?.fields).toEqual({
        level: 3,
        level_set_at: localDay(),
      }),
    );
    await waitFor(() => expect(screen.queryByText(KEPT)).toBeNull());
    expect(within(panel).getByRole('radio', { name: 'À l’aise', checked: true })).toBeTruthy();
  });

  it('gives the next idea once one is done without a network', async () => {
    const { repo, skill } = await japanese(['あ', 'い']);
    const { user } = renderApp('/', repo);
    const card = (await screen.findByRole('heading', { name: 'Une idée pour la suite' })).closest(
      'section',
    ) as HTMLElement;

    setOnline(false);
    await user.click(within(card).getByRole('button', { name: 'C’est vu' }));
    expect(within(card).getByText('い')).toBeTruthy();
    await user.click(within(card).getByRole('button', { name: 'C’est vu' }));
    // Nothing left to check: the level the rule suggests.
    expect(within(card).getByText('Le niveau de « Hiragana »')).toBeTruthy();
    await user.click(within(card).getByRole('button', { name: 'Passer à « À l’aise »' }));
    expect(screen.queryByRole('heading', { name: 'Une idée pour la suite' })).toBeNull();

    setOnline(true);
    await waitFor(async () =>
      expect((await repo.listSkills()).find((one) => one.id === skill)).toMatchObject({
        level: 3,
        items_done: 2,
      }),
    );
  });
});

describe('the cards of a view', () => {
  it('moves one to another column; what changed elsewhere meanwhile stays', async () => {
    const { repo, celeste, url } = await games('board');
    const { user } = renderApp(url, repo);
    const board = await screen.findByRole('group', { name: 'Colonnes de la vue « Mes jeux »' });
    const column = (name: string) => within(board).getByRole('region', { name });

    setOnline(false);
    await user.click(within(board).getByRole('button', { name: 'Déplacer « Celeste »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Vers « En cours »' }));
    expect(titlesIn(column('En cours, 2 fiches'))).toEqual(['Celeste', 'Hades']);
    expect(screen.getByText(KEPT)).toBeTruthy();
    await repo.updateEntry(celeste, { fields: { statut: 'backlog', note: 15 } });

    setOnline(true);
    await waitFor(async () =>
      expect((await repo.getEntry(celeste))?.fields).toEqual({ statut: 'en_cours', note: 15 }),
    );
    await waitFor(() => expect(screen.queryByText(KEPT)).toBeNull());
    expect(titlesIn(column('En cours, 2 fiches'))).toEqual(['Celeste', 'Hades']);
    expect(await within(board).findByRole('img', { name: '15 sur 20' })).toBeTruthy();
    expect(screen.queryByText(/avait aussi changé ailleurs/)).toBeNull();
  });

  it('ranks them in a tier list, the app closed before the network was back', async () => {
    const { repo, view, hades, celeste, url } = await games('tierlist');
    const first = renderApp(url, unreachable(repo));
    const list = await screen.findByRole('group', { name: 'Tier list « Mes jeux »' });
    await first.user.click(screen.getByRole('button', { name: 'Déplacer « Hades »' }));
    await first.user.click(await screen.findByRole('menuitem', { name: 'Ranger en S' }));
    await first.user.click(screen.getByRole('button', { name: 'Déplacer « Celeste »' }));
    await first.user.click(await screen.findByRole('menuitem', { name: 'Ranger en S' }));
    expect(titlesIn(within(list).getByRole('region', { name: 'S, 2 fiches' }))).toEqual([
      'Hades',
      'Celeste',
    ]);
    // The base does not answer, though the device says it has a network: said too.
    expect(await screen.findByText(KEPT)).toBeTruthy();
    expect(screen.getByText(/^« Mes jeux » modifiée sur cet appareil/)).toBeTruthy();
    cleanup();
    expect(await repo.listPlacements(view.id)).toEqual([]);

    renderApp(url, repo);
    const again = await screen.findByRole('region', { name: 'S, 2 fiches' });
    expect(titlesIn(again)).toEqual(['Hades', 'Celeste']);
    await waitFor(async () =>
      expect((await repo.listPlacements(view.id)).map((one) => one.entry_id)).toEqual([
        hades,
        celeste,
      ]),
    );
    await waitFor(() => expect(screen.queryByText(KEPT)).toBeNull());
  });

  it('tries again every 30 seconds while the base does not answer', async () => {
    const { repo, view, url } = await games('tierlist');
    const answer = vi
      .fn((changes: Parameters<Repo['applyKeptChanges']>[0]) => repo.applyKeptChanges(changes))
      .mockRejectedValueOnce(new RepoError('network'))
      .mockRejectedValueOnce(new RepoError('network'));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    const { user } = renderApp(url, { ...repo, applyKeptChanges: answer });
    await user.click(await screen.findByRole('button', { name: 'Déplacer « Hades »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Ranger en A' }));
    expect(await screen.findByText(KEPT)).toBeTruthy();
    expect(answer).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30_000);
    await waitFor(() => expect(answer).toHaveBeenCalledTimes(2));
    await vi.advanceTimersByTimeAsync(30_000);
    await waitFor(() => expect(answer).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.queryByText(KEPT)).toBeNull(), SAVE);
    expect((await repo.listPlacements(view.id)).map((one) => one.tier)).toEqual(['a']);
  });
});

describe('the line that says what waits', () => {
  it('names up to three things, then says how many others', () => {
    const line = (...titles: string[]) => keptEditsText.waiting(titles).split(' modifiée')[0];
    expect(line('Kana')).toBe('« Kana »');
    expect(line('Kana', 'Kanji')).toBe('« Kana » et « Kanji »');
    expect(line('Kana', 'Kanji', 'Zelda')).toBe('« Kana », « Kanji » et « Zelda »');
    expect(line('Kana', 'Kanji', 'Zelda', 'Hades')).toBe('« Kana », « Kanji » et 2 autres');
    expect(keptEditsText.waiting(['Kana', 'Kanji'])).toContain('elles partiront au retour');
  });
});
