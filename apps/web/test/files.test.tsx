import { splitTextPages, type AddedFileKind } from '@damdipedia/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MemoryRepo } from '../src/data/memory-repo';
import { newRepo, renderApp } from './render';

// pdf.js needs a real browser: here a PDF "reads" as two pages.
vi.mock('../src/files/extract', () => ({
  extractPages: async (blob: Blob, kind: AddedFileKind) => {
    if (kind === 'txt') return splitTextPages(await blob.text());
    if (kind === 'pdf')
      return ['Introduction aux Blueprints', 'Le nœud BeginPlay se lance au début'];
    return [];
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A course in "UE5", with nothing added yet. */
async function course(repo: MemoryRepo = newRepo()) {
  const ue5 = await repo.createSpace({ name: 'UE5', color: 'blue', description: null });
  const lesson = await repo.createType({ name: 'Cours', icon: 'book-open', fields: [] });
  const id = await repo.createEntry({ typeId: lesson.id, spaceIds: [ue5.id], title: 'Blueprints' });
  return { repo, ue5, lesson, id };
}

function pdf(name = 'Cours 3.pdf') {
  return new File(['%PDF-1.7'], name, { type: 'application/pdf' });
}

describe('files of an entry', () => {
  it('adds a PDF from the menu, reads its pages, and finds them in the search', async () => {
    const { repo, id } = await course();
    const { user, router } = renderApp(`/fiches/${id}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Ajouter un fichier' }));
    await user.upload(screen.getByLabelText('Ajouter un fichier', { selector: 'input' }), pdf());

    const files = await screen.findByRole('region', { name: 'Fichiers (1)' });
    expect(await within(files).findByText(/PDF · 8 o · 2 pages lues/)).toBeTruthy();
    expect(
      within(files)
        .getByRole('link', { name: /Cours 3\.pdf/ })
        .getAttribute('href'),
    ).toMatch(/^https:\/\/storage\.test\/user-a\//);

    await router.navigate('/chercher?q=beginplay');
    const result = await screen.findByRole('link', { name: /Cours 3\.pdf, page 2/ });
    expect(within(result).getByText('BeginPlay')).toBeTruthy();
    await user.click(result);

    await waitFor(() => expect(router.state.location.search).toContain('page=2'));
    const opened = await screen.findByRole('link', { name: 'Ouvrir à la page 2' });
    expect(opened.getAttribute('href')).toMatch(/#page=2$/);
  });

  it('adds files dropped on the page; a text is read, a picture is not, others are refused', async () => {
    const { repo, id } = await course();
    renderApp(`/fiches/${id}`, repo);
    await screen.findByRole('textbox', { name: 'Titre' });

    const files = [
      new File(['Raccourcis : Ctrl+E pour'], 'notes.md'),
      new File(['png'], 'graphe.png', { type: 'image/png' }),
      new File(['zip'], 'projet.zip'),
    ];
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], files } });
    fireEvent(window, drop);

    const list = await screen.findByRole('region', { name: 'Fichiers (2)' });
    expect(await within(list).findByText(/Texte · 24 o · texte lu/)).toBeTruthy();
    expect(within(list).getByText('Image · 3 o')).toBeTruthy();
    expect(
      await screen.findByText(/« projet\.zip » n’a pas été ajouté\. Ce fichier n’est pas accepté/),
    ).toBeTruthy();
    expect((await repo.searchAll('raccourcis'))[0]?.file_name).toBe('notes.md');
  });

  it('deletes a file after a confirmation, for good', async () => {
    const { repo, id } = await course();
    await repo.addFile(id, pdf('Vieux cours.pdf'));
    const { user } = renderApp(`/fiches/${id}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Supprimer « Vieux cours.pdf »' }));
    const dialog = await screen.findByRole('dialog', { name: 'Supprimer « Vieux cours.pdf » ?' });
    expect(within(dialog).getByText(/ne passe pas par la corbeille/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }));

    await waitFor(() => expect(screen.queryByRole('region', { name: /Fichiers/ })).toBeNull());
    expect(await repo.listEntryFiles(id)).toEqual([]);
    expect(repo.storedFileCount()).toBe(0);
  });

  it('reads the text again when reading stopped', async () => {
    const { repo, id } = await course();
    // Sent, but the tab closed before its text was read.
    await repo.addFile(id, pdf());
    const { user } = renderApp(`/fiches/${id}`, repo);

    expect(await screen.findByText(/Lecture du texte interrompue/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Relancer la lecture' }));
    expect(await screen.findByText(/2 pages lues/)).toBeTruthy();
  });

  it('covers the cards of a gallery with the first picture added', async () => {
    const { repo, ue5, lesson, id } = await course();
    await repo.addFile(id, new File(['png'], 'jaquette.png', { type: 'image/png' }));
    const view = await repo.createView({
      spaceId: ue5.id,
      typeId: lesson.id,
      name: 'Couvertures',
      layout: 'gallery',
      config: {
        sort: null,
        filters: [],
        group_by: null,
        hidden: [],
        cover: '$picture',
      },
    });
    renderApp(`/espaces/${ue5.id}?vue=${view.id}`, repo);

    await screen.findByRole('link', { name: /Blueprints/ });
    await waitFor(() =>
      expect(document.querySelector('main img')?.getAttribute('src')).toMatch(
        /^https:\/\/storage\.test\/user-a\//,
      ),
    );
  });
});

describe('details of links', () => {
  const TRAILER = { key: 'bande', label: 'Bande-annonce', kind: 'youtube' } as const;
  const REPO = { key: 'repo', label: 'Repo', kind: 'github_repo' } as const;

  function answer(body: unknown, status = 200) {
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  }

  it('shows the title and channel of a video, read once from YouTube then kept', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Jeux', color: 'green', description: null });
    const game = await repo.createType({ name: 'Jeu', icon: 'gamepad-2', fields: [TRAILER] });
    const id = await repo.createEntry({ typeId: game.id, spaceIds: [space.id], title: 'Zelda' });
    await repo.updateEntry(id, {
      fields: { bande: 'https://www.youtube.com/watch?v=uHGShqcAHlQ' },
    });
    const fetch = vi.fn((url: string) => {
      expect(url).toContain('youtube.com/oembed');
      return answer({ title: 'Tears of the Kingdom – Trailer', author_name: 'Nintendo' });
    });
    vi.stubGlobal('fetch', fetch);

    const { router } = renderApp(`/fiches/${id}`, repo);
    expect(await screen.findByText('Tears of the Kingdom – Trailer')).toBeTruthy();
    expect(screen.getByText('Chaîne : Nintendo')).toBeTruthy();
    expect(await repo.listLinkPreviews('youtube', ['uHGShqcAHlQ'])).toHaveLength(1);

    await router.navigate('/');
    await router.navigate(`/fiches/${id}`);
    expect(await screen.findByText('Tears of the Kingdom – Trailer')).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('shows a repo, and says so when GitHub limits the calls', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Dev', color: 'blue', description: null });
    const project = await repo.createType({ name: 'Projet', icon: 'code', fields: [REPO] });
    const id = await repo.createEntry({ typeId: project.id, spaceIds: [space.id], title: 'Vite' });
    await repo.updateEntry(id, { fields: { repo: 'https://github.com/vitejs/vite/tree/main' } });
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url.endsWith('/languages')
          ? answer({ JavaScript: 10, TypeScript: 900 })
          : answer({
              full_name: 'vitejs/vite',
              description: 'Next generation frontend tooling.',
              stargazers_count: 1,
              topics: ['build-tool'],
              pushed_at: '2026-12-10T08:00:00Z',
              archived: false,
            }),
      ),
    );

    const { user } = renderApp(`/fiches/${id}`, repo);
    expect(await screen.findByText('vitejs/vite')).toBeTruthy();
    expect(screen.getByText('Next generation frontend tooling.')).toBeTruthy();
    expect(screen.getByText('1 étoile')).toBeTruthy();
    expect(screen.getByText('TypeScript, JavaScript')).toBeTruthy();
    expect(screen.getByText('build-tool')).toBeTruthy();

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }),
        ),
      ),
    );
    await user.click(screen.getByRole('button', { name: 'Relire les détails' }));
    expect(await screen.findByText(/GitHub limite les appels sans compte/)).toBeTruthy();
    // What was kept stays shown.
    expect(screen.getByText('vitejs/vite')).toBeTruthy();
  });
});
