import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MemoryRepo } from '../src/data/memory-repo';
import { localDay } from '../src/lib/dates';
import { newRepo, renderApp } from './render';

const SAVE = { timeout: 3000 };

async function japanese(items: string[] = ['あ', 'い']) {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Japonais', color: 'pink', description: null });
  const skill = await repo.createSkill({ spaceId: space.id, title: 'Hiragana' });
  for (const label of items) await repo.addSkillItem(skill, label);
  return { repo, space, skill };
}

/** A session of today in the space, with its difficulties. */
async function session(repo: MemoryRepo, spaceId: string, difficulties: string) {
  const type = (await repo.listTypes()).find((candidate) => candidate.system_kind === 'session');
  const id = await repo.createEntry({ typeId: type?.id ?? '', spaceIds: [spaceId] });
  await repo.updateEntry(id, { fields: { date: localDay(), difficulties } });
  return id;
}

async function ideaCard() {
  const heading = await screen.findByRole('heading', { name: 'Une idée pour la suite' });
  return heading.closest('section') as HTMLElement;
}

describe('« Une idée pour la suite » on « Aujourd’hui » (spec 6.7)', () => {
  it('proposes the next thing to know, and « C’est vu » checks it', async () => {
    const { repo, skill, space } = await japanese();
    const { user } = renderApp('/', repo);

    const card = await ideaCard();
    expect(within(card).getByText('あ')).toBeTruthy();
    expect(within(card).getByRole('link', { name: '« Hiragana »' }).getAttribute('href')).toBe(
      `/espaces/${space.id}?competence=${skill}`,
    );

    await user.click(within(card).getByRole('button', { name: 'C’est vu' }));
    await waitFor(async () =>
      expect((await repo.listSkillItems(skill)).find((item) => item.label === 'あ')?.done).toBe(
        true,
      ),
    );
    expect(await within(card).findByText('い', {}, SAVE)).toBeTruthy();
  });

  it('shows another idea, puts one aside until tomorrow, and sets a difficulty aside', async () => {
    const { repo, space } = await japanese(['あ']);
    const sessionId = await session(repo, space.id, 'ぬ et め\nla ligne は');
    const { user } = renderApp('/', repo);

    const card = await ideaCard();
    expect(within(card).getByText('あ')).toBeTruthy();
    await user.click(within(card).getByRole('button', { name: 'Autre idée' }));
    expect(within(card).getByText('ぬ et め')).toBeTruthy();
    expect(within(card).getByRole('link', { name: /\d{4}/ }).getAttribute('href')).toBe(
      `/fiches/${sessionId}`,
    );

    await user.click(within(card).getByRole('button', { name: 'Pas maintenant' }));
    await waitFor(async () =>
      expect((await repo.getNextStepSettings()).snoozed).toEqual({
        [`difficulty:${sessionId}:ぬ et め`]: localDay(),
      }),
    );
    // The next one takes its place.
    expect(await within(card).findByText('la ligne は')).toBeTruthy();

    await user.click(within(card).getByRole('button', { name: 'C’est réglé' }));
    await waitFor(async () =>
      expect((await repo.getNextStepSettings()).done).toEqual({
        [`difficulty:${sessionId}:la ligne は`]: localDay(),
      }),
    );
    expect(await within(card).findByText('あ')).toBeTruthy();
    expect(within(card).queryByRole('button', { name: 'Autre idée' })).toBeNull();
  });

  it('shows nothing when no rule applies', async () => {
    const repo = newRepo();
    await repo.createSpace({ name: 'Jeux', color: null, description: null });
    renderApp('/', repo);

    expect(await screen.findByRole('heading', { name: /Qu’as-tu fait/ })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Une idée pour la suite' })).toBeNull();
  });
});

describe('« Prochaine étape » in the panel of a skill', () => {
  it('proposes the level the rule suggests, then says nothing presses', async () => {
    const { repo, space, skill } = await japanese(['あ']);
    const [item] = await repo.listSkillItems(skill);
    await repo.updateSkillItem(item?.id ?? '', { done: true });
    const { user } = renderApp(`/espaces/${space.id}?competence=${skill}`, repo);

    const panel = await screen.findByRole('complementary', { name: 'Hiragana' });
    const step = (await within(panel).findByRole('heading', { name: 'Prochaine étape' })).closest(
      'section',
    ) as HTMLElement;
    expect(within(step).getByText('Le niveau de « Hiragana »')).toBeTruthy();
    await user.click(within(step).getByRole('button', { name: 'Passer à « À l’aise »' }));
    await waitFor(async () =>
      expect((await repo.listSkills()).find((one) => one.id === skill)?.level).toBe(3),
    );
    expect(await within(step).findByText('Tout est coché, rien ne presse ici.')).toBeTruthy();
  });
});

describe('the setting of the next step', () => {
  it('turns it off, on « Aujourd’hui » and in the panels', async () => {
    const { repo, space, skill } = await japanese();
    const { user, router } = renderApp('/reglages', repo);

    const box = await screen.findByLabelText('Proposer une idée pour la suite');
    expect((box as HTMLInputElement).checked).toBe(true);
    await user.click(box);
    await waitFor(async () => expect((await repo.getNextStepSettings()).off).toBe(true));

    await router.navigate('/');
    expect(await screen.findByRole('heading', { name: /Qu’as-tu fait/ })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Une idée pour la suite' })).toBeNull();

    await router.navigate(`/espaces/${space.id}?competence=${skill}`);
    const panel = await screen.findByRole('complementary', { name: 'Hiragana' });
    expect(within(panel).queryByRole('heading', { name: 'Prochaine étape' })).toBeNull();
  });
});
