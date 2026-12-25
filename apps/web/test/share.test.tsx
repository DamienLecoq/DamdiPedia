import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { readShare } from '../src/capture/share';
import { newRepo, renderApp } from './render';

afterEach(() => {
  localStorage.clear();
});

function share(fields: Record<string, string>) {
  return `/partager?${new URLSearchParams(fields).toString()}`;
}

describe('a share from another app', () => {
  it('reads the text once and finds its link, wherever the app put it', () => {
    expect(readShare(new URLSearchParams({ text: 'https://youtu.be/dQw4w9WgXcQ' }))).toEqual({
      text: 'https://youtu.be/dQw4w9WgXcQ',
      link: 'https://youtu.be/dQw4w9WgXcQ',
    });
    expect(
      readShare(
        new URLSearchParams({
          title: 'Les particules',
          text: 'À lire : https://example.com/particules',
          url: 'https://example.com/particules',
        }),
      ),
    ).toEqual({
      text: 'Les particules\nÀ lire : https://example.com/particules',
      link: 'https://example.com/particules',
    });
    expect(readShare(new URLSearchParams({ text: 'Une idée' }))).toEqual({
      text: 'Une idée',
      link: null,
    });
  });

  it('puts a text in the capture of Aujourd’hui, after what was being written', async () => {
    const { user, router } = renderApp(share({ title: 'Recette', text: 'Pâte à crêpes' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    const zone = await screen.findByLabelText<HTMLTextAreaElement>('Récit de ta séance');
    expect(zone.value).toBe('Recette\nPâte à crêpes');

    await user.type(zone, ' et sucre');
    await router.navigate(share({ text: 'https://example.com/page' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect((await screen.findByLabelText<HTMLTextAreaElement>('Récit de ta séance')).value).toBe(
      'Recette\nPâte à crêpes et sucre\n\nhttps://example.com/page',
    );
  });

  it('offers to import a YouTube video into a space, its address filled in', async () => {
    const repo = newRepo();
    await repo.createSpace({ name: 'Japonais', color: null, description: null });
    const guitar = await repo.createSpace({ name: 'Guitare', color: null, description: null });
    const { user } = renderApp(share({ text: 'https://youtu.be/dQw4w9WgXcQ' }), repo);

    expect(await screen.findByRole('heading', { name: 'Lien YouTube partagé' })).toBeTruthy();
    await user.selectOptions(await screen.findByLabelText('Espace'), guitar.id);
    await user.click(screen.getByRole('button', { name: 'Importer la vidéo' }));
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Importer une vidéo YouTube' }),
    );
    expect(dialog.getByLabelText<HTMLInputElement>('Adresse de la vidéo').value).toBe(
      'https://youtu.be/dQw4w9WgXcQ',
    );
  });

  it('tells a YouTube link instead, when asked', async () => {
    const { user, router } = renderApp(
      share({ text: 'https://www.youtube.com/playlist?list=PL1234567890' }),
    );

    await screen.findByRole('button', { name: 'Importer la playlist' });
    await user.click(screen.getByRole('button', { name: 'En faire un récit' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect((await screen.findByLabelText<HTMLTextAreaElement>('Récit de ta séance')).value).toBe(
      'https://www.youtube.com/playlist?list=PL1234567890',
    );
  });
});
