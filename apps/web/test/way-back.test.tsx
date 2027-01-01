import { createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { newRepo, renderInBrowser } from './render';

/**
 * « Écran précédent » (plan, line 67): the arrow of the sidebar, always there on a computer, and
 * the screens that close back to where they were opened from.
 */

let opened: ReturnType<typeof renderInBrowser> | null = null;

function open(path: string, repo = newRepo()) {
  opened = renderInBrowser(path, repo);
  return opened;
}

afterEach(() => {
  opened?.unmount();
  opened?.router.dispose();
  opened = null;
});

const sidebar = () => within(screen.getByRole('navigation', { name: 'Navigation principale' }));
const arrow = () => sidebar().getByRole<HTMLButtonElement>('button', { name: 'Écran précédent' });
const address = () => window.location.pathname + window.location.search + window.location.hash;
/** How many screens of the app are behind this one. */
const behind = () => (window.history.state as { idx: number }).idx;

async function spaceWithSkills() {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Japonais', color: 'blue', description: null });
  const kana = await repo.createSkill({ spaceId: space.id, title: 'Hiragana' });
  const kanji = await repo.createSkill({ spaceId: space.id, title: 'Kanji' });
  return { repo, space, kana, kanji };
}

describe('the arrow back', () => {
  it('goes back one screen at a time, and rests on the first', async () => {
    const { user } = open('/');
    expect(arrow().disabled).toBe(true);

    await user.click(sidebar().getByRole('link', { name: 'Journal' }));
    await screen.findByRole('heading', { level: 1, name: 'Journal' });
    await user.click(sidebar().getByRole('link', { name: 'Corbeille' }));
    await screen.findByRole('heading', { level: 1, name: 'Corbeille' });

    await user.click(arrow());
    await screen.findByRole('heading', { level: 1, name: 'Journal' });
    expect(arrow().disabled).toBe(false);
    await user.click(arrow());
    await waitFor(() => expect(address()).toBe('/'));
    await waitFor(() => expect(arrow().disabled).toBe(true));
  });

  it('leads to Aujourd’hui from a page opened by its link', async () => {
    const { user } = open('/corbeille');
    await screen.findByRole('heading', { level: 1, name: 'Corbeille' });
    expect(arrow().disabled).toBe(false);
    await user.click(arrow());
    await waitFor(() => expect(address()).toBe('/'));
    // In its place: nothing is behind, the arrow rests.
    expect(behind()).toBe(0);
    await waitFor(() => expect(arrow().disabled).toBe(true));
  });
});

describe('closing what a screen opened', () => {
  it('comes back to the space from a skill, which the arrow does not open again', async () => {
    const { repo, space, kana } = await spaceWithSkills();
    const { user } = open('/', repo);
    await user.click(await sidebar().findByRole('link', { name: 'Japonais' }));
    await user.click(await screen.findByRole('link', { name: /Hiragana/ }));
    await screen.findByRole('complementary', { name: 'Hiragana' });
    expect(address()).toBe(`/espaces/${space.id}?competence=${kana}`);
    expect(behind()).toBe(2);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(address()).toBe(`/espaces/${space.id}`));
    expect(behind()).toBe(1);
    await user.click(arrow());
    await waitFor(() => expect(address()).toBe('/'));
  });

  it('comes back to the space after several skills gone through', async () => {
    const { repo, space, kanji } = await spaceWithSkills();
    const { user, router } = open('/', repo);
    await user.click(await sidebar().findByRole('link', { name: 'Japonais' }));
    await user.click(await screen.findByRole('link', { name: /Hiragana/ }));
    await screen.findByRole('complementary', { name: 'Hiragana' });
    await router.navigate(`/espaces/${space.id}?competence=${kanji}`);
    await screen.findByRole('complementary', { name: 'Kanji' });
    expect(behind()).toBe(3);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(address()).toBe(`/espaces/${space.id}`));
    expect(behind()).toBe(1);
  });

  it('shows the space in place of a skill opened by its link', async () => {
    const { repo, space, kana } = await spaceWithSkills();
    const { user } = open(`/espaces/${space.id}?competence=${kana}`, repo);
    await screen.findByRole('complementary', { name: 'Hiragana' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(address()).toBe(`/espaces/${space.id}`));
    expect(behind()).toBe(0);
  });

  it('does not take another space for its own', async () => {
    const { repo, space, kana } = await spaceWithSkills();
    const guitar = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
    const { user, router } = open(`/espaces/${guitar.id}`, repo);
    await screen.findByRole('heading', { level: 1, name: 'Guitare' });
    await router.navigate(`/espaces/${space.id}?competence=${kana}`);
    await screen.findByRole('complementary', { name: 'Hiragana' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(address()).toBe(`/espaces/${space.id}`));
    // The other space is still behind.
    expect(behind()).toBe(1);
    await user.click(arrow());
    await waitFor(() => expect(address()).toBe(`/espaces/${guitar.id}`));
  });

  it('goes back to the skill a training was started from, by its cross', async () => {
    const { repo, space, kana } = await spaceWithSkills();
    await repo.addSkillItem(kana, 'あ');
    const skill = `/espaces/${space.id}?competence=${kana}`;
    const { user } = open(skill, repo);
    const panel = within(await screen.findByRole('complementary', { name: 'Hiragana' }));
    await user.click(await panel.findByRole('button', { name: 'S’entraîner' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'S’entraîner' }));
    await user.click(await dialog.findByRole('button', { name: 'Commencer' }));
    await screen.findByRole('main', { name: 'Entraînement' });
    expect(behind()).toBe(1);

    await user.click(await screen.findByRole('link', { name: 'Quitter' }));
    await waitFor(() => expect(address()).toBe(skill));
    expect(behind()).toBe(0);
  });

  it('goes back to the space of an entry put in the trash', async () => {
    const { repo, space } = await spaceWithSkills();
    const type = await repo.createType({ name: 'Mot', icon: null, fields: [] });
    const entry = await repo.createEntry({ typeId: type.id, spaceIds: [space.id], title: 'Neko' });
    const { user, router } = open(`/espaces/${space.id}`, repo);
    await screen.findByRole('heading', { level: 1, name: 'Japonais' });
    await router.navigate(`/fiches/${entry}`);
    await screen.findByDisplayValue('Neko');
    await user.click(screen.getByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mettre à la corbeille' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Mettre à la corbeille' }));
    await waitFor(() => expect(address()).toBe(`/espaces/${space.id}`));
    expect(behind()).toBe(0);
  });

  it('goes back to the types after deleting one', async () => {
    const repo = newRepo();
    await repo.createType({ name: 'Brouillon', icon: null, fields: [] });
    const { user } = open('/reglages/types', repo);
    const main = within(await screen.findByRole('main'));
    await user.click(await main.findByRole('link', { name: /Brouillon/ }));
    await user.click(await main.findByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Supprimer le type' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Supprimer' }));
    await waitFor(() => expect(address()).toBe('/reglages/types'));
    expect(behind()).toBe(0);
    expect(await repo.listTypes()).not.toContainEqual(
      expect.objectContaining({ name: 'Brouillon' }),
    );
  });

  it('leaves the browser its clicks that open a tab', async () => {
    open('/reglages/types');
    const main = within(await screen.findByRole('main'));
    const link = await main.findByRole('link', { name: 'Réglages' });
    const withCtrl = createEvent.click(link, { ctrlKey: true });
    fireEvent(link, withCtrl);
    expect(withCtrl.defaultPrevented).toBe(false);
    expect(address()).toBe('/reglages/types');
    const plain = createEvent.click(link);
    fireEvent(link, plain);
    expect(plain.defaultPrevented).toBe(true);
    await waitFor(() => expect(address()).toBe('/reglages'));
  });
});
