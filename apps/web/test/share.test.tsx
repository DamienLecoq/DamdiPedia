import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readShare } from '../src/capture/share';
import { newRepo, renderApp } from './render';

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

function share(fields: Record<string, string>) {
  return `/partager?${new URLSearchParams(fields).toString()}`;
}

/** The files of a share, as the service worker leaves them for the page (public/share-target.js). */
function sharedFiles(shareId: string, files: File[]) {
  const store = new Map<string, { headers: Headers; blob: () => Promise<Blob> }>();
  files.forEach((file, n) =>
    store.set(`https://app.test/__partage/${shareId}/${n}`, {
      headers: new Headers({
        'x-file-name': encodeURIComponent(file.name),
        'content-type': file.type,
      }),
      blob: () => Promise.resolve(file),
    }),
  );
  const cache = {
    keys: () => Promise.resolve([...store.keys()].map((url) => ({ url }))),
    match: (request: { url: string }) => Promise.resolve(store.get(request.url)),
    delete: (request: { url: string }) => Promise.resolve(store.delete(request.url)),
  };
  vi.stubGlobal('caches', { open: () => Promise.resolve(cache) });
  return store;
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

  it('joins the photos and files shared to the draft, the text after it', async () => {
    const left = sharedFiles('partage-1', [
      new File(['jpeg'], 'IMG_1.jpg', { type: 'image/jpeg' }),
      new File(['%PDF'], 'cours', { type: 'application/pdf' }),
    ]);
    const { router } = renderApp(share({ text: 'Séance du jour', fichiers: 'partage-1' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect((await screen.findByLabelText<HTMLTextAreaElement>('Récit de ta séance')).value).toBe(
      'Séance du jour',
    );
    expect(await screen.findByRole('img', { name: 'Photo « IMG_1.jpg »' })).toBeTruthy();
    // Named after its type, when its name says nothing.
    expect(screen.getByText('cours.pdf')).toBeTruthy();
    expect(left.size).toBe(0);
  });

  it('says which shared files are not joined, the rest kept', async () => {
    sharedFiles('partage-2', [
      new File(['zip'], 'archive.zip', { type: 'application/zip' }),
      new File(['notes'], 'notes.md', { type: 'text/markdown' }),
    ]);
    const { router } = renderApp(share({ fichiers: 'partage-2' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(
      /« archive\.zip » n’est pas joint/,
    );
    expect(
      screen.getByText('Le reste du partage t’attend dans ton récit, sur « Aujourd’hui ».'),
    ).toBeTruthy();
    await router.navigate('/');
    expect(await screen.findByText('notes.md')).toBeTruthy();
  });

  it('says when the files shared did not arrive, the text kept', async () => {
    const { router } = renderApp(share({ text: 'Le tableau du cours', perdus: '1' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(
      /ne sont pas arrivés : mets DamdiPedia à jour/,
    );
    await router.navigate('/');
    expect((await screen.findByLabelText<HTMLTextAreaElement>('Récit de ta séance')).value).toBe(
      'Le tableau du cours',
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
