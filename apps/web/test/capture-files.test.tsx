import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newRepo, renderApp } from './render';

/** Photos and files joined to what is told (step 12). */

async function withSpace(name = 'Japonais') {
  const repo = newRepo();
  const space = await repo.createSpace({ name, color: 'pink', description: null });
  return { repo, space };
}

function zone() {
  return screen.getByLabelText<HTMLTextAreaElement>('Récit de ta séance');
}

function picker() {
  return screen.getByLabelText<HTMLInputElement>('Photos ou fichiers à joindre');
}

function photo(name = 'cahier.jpg') {
  return new File(['jpeg'], name, { type: 'image/jpeg' });
}

/** The picture of a file once its link is read. */
async function pictureOf(name: string) {
  await waitFor(() =>
    expect(screen.getByRole('img', { name }).getAttribute('src')).toMatch(
      /^https:\/\/storage\.test\//,
    ),
  );
  return screen.getByRole('img', { name });
}

function setOnline(value: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);
  act(() => {
    window.dispatchEvent(new Event(value ? 'online' : 'offline'));
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  window.dispatchEvent(new Event('online'));
});

describe('photos and files joined to what is told', () => {
  it('files a photo alone as a session, the photo with it, shown in the journal', async () => {
    const { repo, space } = await withSpace();
    const { user } = renderApp('/', repo);

    await user.upload(picker(), photo());
    expect(await screen.findByRole('img', { name: 'Photo « cahier.jpg »' })).toBeTruthy();
    // A photo is enough to tell something.
    await user.click(screen.getByRole('button', { name: 'Ranger moi-même' }));

    expect(await screen.findByRole('heading', { name: 'Où ranger ta séance ?' })).toBeTruthy();
    await pictureOf('Photo « cahier.jpg »');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('heading', { name: 'C’est rangé !' })).toBeTruthy();

    const [session] = await repo.listSessions();
    expect(session).toMatchObject({ content_text: '', space_ids: [space.id] });
    const files = await repo.listEntryFiles(session?.id ?? '');
    expect(files).toMatchObject([{ name: 'cahier.jpg', kind: 'image', extract_status: 'skipped' }]);
    expect(session?.picture_id).toBe(files[0]?.id);

    await user.click(screen.getByRole('link', { name: 'journal de Japonais' }));
    await screen.findByRole('heading', { level: 1, name: 'Journal' });
    await waitFor(() =>
      expect(document.querySelector('a[href^="/fiches/"] img')?.getAttribute('src')).toMatch(
        /^https:\/\/storage\.test\//,
      ),
    );
  });

  it('gives the photo back to what was told when the filing is undone', async () => {
    const { repo } = await withSpace();
    const { user } = renderApp('/', repo);

    await user.type(zone(), 'Kana');
    await user.upload(picker(), photo());
    await user.click(screen.getByRole('button', { name: 'Ranger moi-même' }));
    await user.click(await screen.findByRole('button', { name: 'Enregistrer' }));
    await user.click(await screen.findByRole('button', { name: 'Annuler' }));

    expect(await screen.findByRole('heading', { name: 'Où ranger ta séance ?' })).toBeTruthy();
    expect(await screen.findByRole('img', { name: 'Photo « cahier.jpg »' })).toBeTruthy();
    expect(await repo.listSessions()).toEqual([]);
    const [capture] = await repo.listPendingCaptures();
    expect(await repo.listCaptureFiles([capture?.id ?? ''])).toMatchObject([
      { name: 'cahier.jpg', entry_id: null },
    ]);

    // Back to the text: the photo is there, saved, and nothing is joined twice.
    await user.click(screen.getByRole('button', { name: 'Retour' }));
    expect(zone().value).toBe('Kana');
    expect(await screen.findByRole('img', { name: 'Photo « cahier.jpg »' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retirer « cahier.jpg »' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Ranger moi-même' }));
    await screen.findByRole('heading', { name: 'Où ranger ta séance ?' });
    expect(await repo.listCaptureFiles([capture?.id ?? ''])).toHaveLength(1);
  });

  it('keeps the files of a draft when leaving the page, and takes one out', async () => {
    const { repo } = await withSpace();
    const { user, router } = renderApp('/', repo);

    await user.upload(picker(), [photo(), new File(['Hiragana'], 'notes.md')]);
    expect(await screen.findByText('notes.md')).toBeTruthy();
    await router.navigate('/journal');
    await screen.findByRole('heading', { level: 1, name: 'Journal' });
    await router.navigate('/');

    expect(await screen.findByRole('img', { name: 'Photo « cahier.jpg »' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Retirer « notes.md »' }));
    expect(screen.queryByText('notes.md')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Retirer « cahier.jpg »' }));
    // Nothing told any more.
    expect(screen.getByRole('button', { name: 'Ranger moi-même' }).hasAttribute('disabled')).toBe(
      true,
    );
  });

  it('refuses a file the app does not take, and an eleventh', async () => {
    const { repo } = await withSpace();
    const { user } = renderApp('/', repo);

    fireEvent.change(picker(), { target: { files: [new File(['zip'], 'projet.zip')] } });
    expect(
      await screen.findByText(/« projet\.zip » n’est pas joint : seuls les photos/),
    ).toBeTruthy();

    await user.upload(
      picker(),
      Array.from({ length: 11 }, (_, index) => photo(`page-${index + 1}.jpg`)),
    );
    expect(await screen.findByText(/10 photos ou fichiers au plus par récit/)).toBeTruthy();
    expect(screen.getAllByRole('img', { name: /^Photo « page-/ })).toHaveLength(10);
    expect(screen.getByRole('button', { name: 'Joindre' }).hasAttribute('disabled')).toBe(true);
  });

  it('keeps a photo told without a network on this device, then sends it with its capture', async () => {
    const repo = newRepo();
    setOnline(false);
    const { user } = renderApp('/', repo);

    await user.type(await screen.findByLabelText('Récit de ta séance'), 'Kana dans le train');
    await user.upload(picker(), photo());
    await user.click(screen.getByRole('button', { name: 'Ranger moi-même' }));
    expect(await screen.findByRole('heading', { name: 'Gardé sur cet appareil' })).toBeTruthy();
    expect(await repo.listPendingCaptures()).toEqual([]);

    setOnline(true);
    await waitFor(async () => expect(await repo.listPendingCaptures()).toHaveLength(1));
    const [sent] = await repo.listPendingCaptures();
    await waitFor(async () =>
      expect(await repo.listCaptureFiles([sent?.id ?? ''])).toMatchObject([
        { name: 'cahier.jpg', entry_id: null },
      ]),
    );
  });

  it('shows the photos of what waits in "À ranger", thrown away with it', async () => {
    const repo = newRepo();
    const file = {
      id: crypto.randomUUID(),
      name: 'tableau.png',
      mime: 'image/png',
      size_bytes: 3,
      kind: 'image',
    } as const;
    const capture = await repo.createCapture('', crypto.randomUUID(), [file]);
    await repo.storeCaptureFile(file, new Blob(['png'], { type: 'image/png' }));
    const { user } = renderApp('/a-ranger', repo);

    await pictureOf('Photo « tableau.png »');
    await user.click(screen.getByRole('button', { name: 'Jeter' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Jeter ce récit ?' }));
    await user.click(dialog.getByRole('button', { name: 'Jeter' }));

    expect(await screen.findByText('Tout est rangé.')).toBeTruthy();
    expect(await repo.listCaptureFiles([capture.id])).toEqual([]);
    expect(repo.storedFileCount()).toBe(0);
  });
});
