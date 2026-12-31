import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isHeic, type HeicAnswer, type HeicRequest } from '../src/lib/heic';
import { readHeic, type Pixels } from '../src/lib/heic-read';
import { keepablePhoto, shrinkPhoto } from '../src/lib/photos';
import { newRepo, renderApp } from './render';

/**
 * Photos in HEIC, as phones take them (line 65 of the plan). The fixtures were written by
 * libheif: 64 × 48, a color in each quarter (red, green, blue, white), the second turned by the
 * phone. Drawing on a canvas and the worker are tried in a real browser, not here.
 */

const libheif = dirname(createRequire(import.meta.url).resolve('libheif-js/package.json'));
const file = readFileSync(join(libheif, 'libheif-wasm/libheif.wasm'));
const wasm = () => new Uint8Array(file).buffer;
const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', name)));

/** The name of the color at the middle of a quarter. */
function colorAt({ width, height, data }: Pixels, right: boolean, bottom: boolean): string {
  const x = Math.floor(width * (right ? 0.75 : 0.25));
  const y = Math.floor(height * (bottom ? 0.75 : 0.25));
  const [red = 0, green = 0, blue = 0] = data.slice((y * width + x) * 4);
  if (Math.min(red, green, blue) > 200) return 'white';
  return red > green && red > blue ? 'red' : green > blue ? 'green' : 'blue';
}

const heic = (
  name: string,
  type: string,
  content: BlobPart = new Uint8Array(fixture('photo.heic')),
) => new File([content], name, { type });

describe('HEIC photos', () => {
  it('reads the picture of a file', async () => {
    const pixels = await readHeic(fixture('photo.heic'), wasm());
    expect([pixels.width, pixels.height]).toEqual([64, 48]);
    expect(colorAt(pixels, false, false)).toBe('red');
    expect(colorAt(pixels, true, false)).toBe('green');
    expect(colorAt(pixels, false, true)).toBe('blue');
    expect(colorAt(pixels, true, true)).toBe('white');
  });

  it('turns it the way the phone held', async () => {
    const pixels = await readHeic(fixture('photo-tournee.heic'), wasm());
    // A quarter turn to the right: what was at the bottom left is now at the top left.
    expect([pixels.width, pixels.height]).toEqual([48, 64]);
    expect(colorAt(pixels, false, false)).toBe('blue');
    expect(colorAt(pixels, true, false)).toBe('red');
    expect(colorAt(pixels, false, true)).toBe('white');
    expect(colorAt(pixels, true, true)).toBe('green');
  });

  it('says so when the file is damaged or not a photo', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await expect(readHeic(fixture('photo.heic').slice(0, 200), wasm())).rejects.toThrow();
    await expect(readHeic(new Uint8Array([1, 2, 3]), wasm())).rejects.toThrow();
  });

  it('knows one by its type, its name, or its first bytes when it was renamed', async () => {
    expect(await isHeic(heic('20261231_120000.heic', ''))).toBe(true);
    expect(await isHeic(heic('IMG_1.HEIF', ''))).toBe(true);
    expect(await isHeic(heic('1000012345', 'image/heic', 'x'))).toBe(true);
    expect(await isHeic(heic('photo.jpg', 'image/jpeg'))).toBe(true);
    expect(await isHeic(heic('photo.jpg', 'image/jpeg', 'jpeg'))).toBe(false);
    expect(await isHeic(heic('notes.md', 'text/markdown', 'heic'))).toBe(false);
  });
});

/** The worker, played by the test: it gives `answer` to what it is asked. */
function fakeWorker(answer: (request: HeicRequest) => HeicAnswer) {
  const asked: HeicRequest[] = [];
  const stopped = vi.fn();
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: ((event: { data: HeicAnswer }) => void) | null = null;
      terminate = stopped;
      postMessage(request: HeicRequest) {
        asked.push(request);
        queueMicrotask(() => this.onmessage?.({ data: answer(request) }));
      }
    },
  );
  return { asked, stopped };
}

describe('a HEIC photo joined, sent or added to an entry', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('becomes a JPEG of the same name, light for the AI, whole for an entry', async () => {
    const { asked, stopped } = fakeWorker(() => ({ jpeg: new Blob(['jpeg']) }));
    const sent = await shrinkPhoto(heic('exercices.heic', 'image/heic'));
    expect([sent.name, sent.type, await sent.text()]).toEqual([
      'exercices.jpg',
      'image/jpeg',
      'jpeg',
    ]);
    const kept = await keepablePhoto(heic('exercices.HEIC', ''));
    expect([kept.name, kept.type]).toEqual(['exercices.jpg', 'image/jpeg']);
    expect(asked.map((one) => one.longestSide)).toEqual([2000, 4096]);
    // The worker goes with the photo: a phone gets its memory back.
    expect(stopped).toHaveBeenCalledTimes(2);
  });

  it('is left as it is when it cannot be read, and any other file too', async () => {
    const { asked } = fakeWorker(() => ({ problem: 'Error: No picture in this HEIC file' }));
    const damaged = heic('exercices.heic', 'image/heic');
    expect(await shrinkPhoto(damaged)).toBe(damaged);
    expect(asked).toHaveLength(1);
    const pdf = new File(['%PDF'], 'cours.pdf', { type: 'application/pdf' });
    expect(await keepablePhoto(pdf)).toBe(pdf);
    expect(asked).toHaveLength(1);
  });
});

describe('HEIC photos, wherever the app takes photos', () => {
  afterEach(() => vi.unstubAllGlobals());

  async function lesson() {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Japonais', color: 'pink', description: null });
    const type = await repo.createType({ name: 'Cours', icon: 'book', fields: [] });
    const id = await repo.createEntry({ typeId: type.id, spaceIds: [space.id], title: 'Kana' });
    return { repo, space, id };
  }

  it('joins one to what is told, and says which one cannot be read', async () => {
    const { repo } = await lesson();
    fakeWorker(({ file }) =>
      file.name.startsWith('floue') ? { problem: 'damaged' } : { jpeg: new Blob(['jpeg']) },
    );
    const { user } = renderApp('/', repo);
    const picker = await screen.findByLabelText('Photos ou fichiers à joindre');

    await user.upload(picker, [heic('cahier.heic', ''), heic('floue.heic', 'image/heic')]);
    expect(await screen.findByRole('img', { name: 'Photo « cahier.jpg »' })).toBeTruthy();
    expect(
      await screen.findByText(
        '« floue.heic » n’est pas jointe : l’app n’arrive pas à lire cette photo.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('img', { name: /floue/ })).toBeNull();
  });

  it('keeps one as a file of an entry', async () => {
    const { repo, id } = await lesson();
    fakeWorker(() => ({ jpeg: new Blob(['jpeg']) }));
    const { user } = renderApp(`/fiches/${id}`, repo);
    await screen.findByRole('textbox', { name: 'Titre' });

    await user.upload(
      screen.getByLabelText('Ajouter un fichier', { selector: 'input' }),
      heic('tableau.HEIC', ''),
    );
    const files = await screen.findByRole('region', { name: 'Fichiers (1)' });
    expect(await within(files).findByText('tableau.jpg')).toBeTruthy();
    expect(await repo.listEntryFiles(id)).toMatchObject([{ name: 'tableau.jpg', kind: 'image' }]);
  });

  it('sends one of the answers written on paper', async () => {
    const { repo, space, id } = await lesson();
    fakeWorker(() => ({ jpeg: new Blob(['jpeg']) }));
    const training = await repo.startTraining({
      spaceId: space.id,
      title: 'Écrire か',
      format: 'handwriting',
      generator: 'ai',
      knowledge: 'base',
      targetIds: [id],
      items: [
        {
          kind: 'handwriting',
          prompt: { text: 'Écris en hiragana : ka' },
          expected: { answer: 'か' },
          targets: [],
        },
      ],
    });
    const correctTraining = vi.fn(() => Promise.resolve({ corrections: [] }));
    const { user } = renderApp(`/entrainements/${training}`, repo, { correctTraining });

    await user.click(await screen.findByRole('button', { name: 'C’est écrit' }));
    await user.upload(
      await screen.findByLabelText('Photo de tes réponses sur papier'),
      heic('feuille.heic', 'image/heic'),
    );
    await user.click(screen.getByRole('button', { name: 'Corriger mes réponses' }));
    await vi.waitFor(() => expect(correctTraining).toHaveBeenCalled());
    const [photo] = await repo.listEntryFiles(training);
    expect(photo).toMatchObject({ name: 'feuille.jpg', kind: 'image' });
    expect(correctTraining).toHaveBeenCalledWith({ training_id: training, photo_ids: [photo?.id] });
  });
});
