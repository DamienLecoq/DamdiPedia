import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newRepo, renderApp } from './render';

/** The screen of a phone held upright: below 640 px. */
function phoneScreen() {
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: query === '(max-width: 639px)',
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('screens of a phone', () => {
  it('lists the entries of a table, each with its values, instead of a table', async () => {
    phoneScreen();
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Guitare', color: null, description: null });
    const song = await repo.createType({
      name: 'Morceau',
      icon: 'music',
      fields: [{ key: 'artiste', label: 'Artiste', kind: 'text' }],
    });
    const id = await repo.createEntry({
      typeId: song.id,
      spaceIds: [space.id],
      title: 'Blackbird',
    });
    await repo.updateEntry(id, { fields: { artiste: 'The Beatles' } });
    renderApp(`/espaces/${space.id}`, repo);

    const list = within(
      await screen.findByRole('group', { name: 'Fiches de la vue « Toutes les fiches »' }),
    );
    expect(screen.queryByRole('table')).toBeNull();
    const item = within(list.getByRole('listitem'));
    expect(item.getByRole('link', { name: 'Blackbird' }).getAttribute('href')).toBe(
      `/fiches/${id}`,
    );
    expect(item.getByText('Type :')).toBeTruthy();
    expect(item.getByText('Morceau')).toBeTruthy();
  });
});
