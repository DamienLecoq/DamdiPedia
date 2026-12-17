import type { YoutubePlaylist } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/lib/api';
import { common } from '../src/texts/common';
import { newRepo, renderApp } from './render';

const PLAYLIST: YoutubePlaylist = {
  id: 'PLabcdefghij',
  title: 'Cours de japonais !',
  channel: 'Sensei',
  truncated: false,
  videos: [
    { video_id: 'aaaaaaaaaa1', title: 'Leçon 1 : les hiragana', position: 1 },
    { video_id: 'aaaaaaaaaa2', title: 'Leçon 2 : les katakana', position: 2 },
  ],
};
const URL = 'https://www.youtube.com/playlist?list=PLabcdefghij';

async function japanese() {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Japonais', color: 'pink', description: null });
  return { repo, space };
}

describe('« Importer une playlist YouTube » (spec 8.8)', () => {
  it('reads the playlist, shows it, then imports a lesson per video', async () => {
    const { repo, space } = await japanese();
    const youtubePlaylist = vi.fn(() => Promise.resolve(PLAYLIST));
    const { user } = renderApp(`/espaces/${space.id}`, repo, { youtubePlaylist });

    await user.click(await screen.findByRole('button', { name: common.more }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Importer une playlist YouTube' }),
    );
    const dialog = await screen.findByRole('dialog');

    // An address without « list= » is not sent.
    const address = within(dialog).getByLabelText('Adresse de la playlist');
    await user.type(address, 'https://www.youtube.com/watch?v=aaaaaaaaaa1');
    await user.click(within(dialog).getByRole('button', { name: 'Lire la playlist' }));
    expect(within(dialog).getByText(/n’est pas celle d’une playlist YouTube/)).toBeTruthy();
    expect(youtubePlaylist).not.toHaveBeenCalled();

    await user.clear(address);
    await user.type(address, URL);
    await user.click(within(dialog).getByRole('button', { name: 'Lire la playlist' }));
    expect(await within(dialog).findByText('Cours de japonais !')).toBeTruthy();
    expect(youtubePlaylist).toHaveBeenCalledWith(URL);
    expect(within(dialog).getByText('par Sensei · 2 vidéos')).toBeTruthy();
    expect(within(dialog).getByText('Leçon 2 : les katakana')).toBeTruthy();

    await user.click(within(dialog).getByRole('button', { name: 'Importer 2 leçons' }));
    expect(await within(dialog).findByText('Playlist importée')).toBeTruthy();
    expect(within(dialog).getByText('2 leçons ajoutées.')).toBeTruthy();
    const [lesson] = await repo.listNextLessons();
    expect(lesson?.lesson_title).toBe('Leçon 1 : les hiragana');
    expect(
      within(dialog).getByRole('link', { name: 'Voir la playlist' }).getAttribute('href'),
    ).toBe(`/fiches/${lesson?.playlist_id}`);

    // The lessons show in their gallery, in the space.
    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }));
    expect(await screen.findByText('Leçon 2 : les katakana')).toBeTruthy();
  });

  it('says why the playlist could not be read', async () => {
    const { repo, space } = await japanese();
    const youtubePlaylist = vi.fn(() =>
      Promise.reject(
        new ApiError('youtube_unavailable', 'L’import de playlists n’est pas encore configuré.'),
      ),
    );
    const { user } = renderApp(`/espaces/${space.id}`, repo, { youtubePlaylist });

    await user.click(await screen.findByRole('button', { name: common.more }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Importer une playlist YouTube' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Adresse de la playlist'), URL);
    await user.click(within(dialog).getByRole('button', { name: 'Lire la playlist' }));
    expect(
      await within(dialog).findByText('L’import de playlists n’est pas encore configuré.'),
    ).toBeTruthy();
  });
});

describe('the next lesson, on « Aujourd’hui » (spec 6.7)', () => {
  it('proposes the next lesson not seen, and « C’est vue » moves to the following one', async () => {
    const { repo, space } = await japanese();
    const imported = await repo.importPlaylist(space.id, PLAYLIST);
    const { user } = renderApp('/', repo);

    const heading = await screen.findByRole('heading', { name: 'Une idée pour la suite' });
    const card = heading.closest('section') as HTMLElement;
    expect(within(card).getByText('Leçon 1 : les hiragana')).toBeTruthy();
    expect(
      within(card).getByRole('link', { name: '« Cours de japonais ! »' }).getAttribute('href'),
    ).toBe(`/fiches/${imported.source_id}`);
    expect(within(card).getByText(/encore 2 à voir/)).toBeTruthy();

    await user.click(within(card).getByRole('button', { name: 'C’est vue' }));
    expect(
      await within(card).findByText('Leçon 2 : les katakana', {}, { timeout: 3000 }),
    ).toBeTruthy();
    await waitFor(async () =>
      expect((await repo.listNextLessons())[0]?.lesson_title).toBe('Leçon 2 : les katakana'),
    );
    expect(within(card).getByText(/la dernière à voir/)).toBeTruthy();
  });
});
