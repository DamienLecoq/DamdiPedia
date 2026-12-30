// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { takeSharedFiles } from '../src/lib/shared-files';
import worker from '../worker';

/** A share with photos or files, received by the service worker or the server (step 12, lot 2). */

const ORIGIN = 'https://app.test';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Cache Storage, in memory. */
function fakeCaches(): CacheStorage {
  const stores = new Map<string, Map<string, Response>>();
  const urlOf = (key: RequestInfo | URL) =>
    new URL(typeof key === 'string' || key instanceof URL ? key : key.url, ORIGIN).href;
  return {
    open(name: string) {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      const cache = {
        put(key: RequestInfo | URL, response: Response) {
          store.set(urlOf(key), response);
          return Promise.resolve();
        },
        keys: () => Promise.resolve([...store.keys()].map((url) => new Request(url))),
        match: (key: RequestInfo | URL) => Promise.resolve(store.get(urlOf(key))?.clone()),
        delete: (key: RequestInfo | URL) => Promise.resolve(store.delete(urlOf(key))),
      };
      return Promise.resolve(cache as unknown as Cache);
    },
  } as unknown as CacheStorage;
}

interface FetchEventLike {
  request: Request;
  respondWith: (response: Promise<Response>) => void;
}

/** A service worker that imports public/share-target.js: what it answers, if anything. */
function serviceWorker(caches: CacheStorage) {
  let listener: ((event: FetchEventLike) => void) | undefined;
  const self = {
    location: { origin: ORIGIN },
    addEventListener(type: string, handle: (event: FetchEventLike) => void) {
      if (type === 'fetch') listener = handle;
    },
  };
  const code = readFileSync(new URL('../public/share-target.js', import.meta.url), 'utf8');
  new Script(code).runInContext(
    createContext({ self, caches, URL, Response, crypto: globalThis.crypto, Date }),
  );
  return (request: Request): Promise<Response> | undefined => {
    let answer: Promise<Response> | undefined;
    listener?.({
      request,
      respondWith: (response) => {
        answer = response;
      },
    });
    return answer;
  };
}

function shareForm(fields: Record<string, string>, files: File[] = []): Request {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  for (const file of files) form.append('files', file);
  return new Request(`${ORIGIN}/partager`, { method: 'POST', body: form });
}

function location(response: Response): URL {
  return new URL(response.headers.get('location') ?? '');
}

describe('a share received by the service worker', () => {
  it('keeps its files for the page, which takes them once, in order', async () => {
    const caches = fakeCaches();
    vi.stubGlobal('caches', caches);
    const receive = serviceWorker(caches);

    const response = await receive(
      shareForm({ title: 'Cours', text: 'Le tableau', url: '' }, [
        new File(['jpeg'], 'IMG 1.jpg', { type: 'image/jpeg' }),
        new File(['%PDF'], 'cours', { type: 'application/pdf' }),
      ]),
    );
    expect(response?.status).toBe(303);
    const page = location(response!);
    expect(page.origin + page.pathname).toBe(`${ORIGIN}/partager`);
    expect(page.searchParams.get('title')).toBe('Cours');
    expect(page.searchParams.get('text')).toBe('Le tableau');
    expect(page.searchParams.has('url')).toBe(false);

    const shareId = page.searchParams.get('fichiers') ?? '';
    const files = await takeSharedFiles(shareId);
    expect(files.map((file) => [file.name, file.type])).toEqual([
      ['IMG 1.jpg', 'image/jpeg'],
      ['cours', 'application/pdf'],
    ]);
    expect(await files[1]?.text()).toBe('%PDF');
    expect(await takeSharedFiles(shareId)).toEqual([]);
  });

  it('opens the page with the text alone when nothing is joined', async () => {
    const receive = serviceWorker(fakeCaches());
    const page = location((await receive(shareForm({ text: 'https://youtu.be/dQw4w9WgXcQ' })))!);
    expect(page.search).toBe('?text=https%3A%2F%2Fyoutu.be%2FdQw4w9WgXcQ');
  });

  it('forgets a share the page never took, once a day old', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-30T08:00:00Z'));
    const caches = fakeCaches();
    vi.stubGlobal('caches', caches);
    const receive = serviceWorker(caches);
    const photo = () => new File(['jpeg'], 'photo.jpg', { type: 'image/jpeg' });

    const first = location((await receive(shareForm({}, [photo()])))!);
    vi.setSystemTime(new Date('2026-12-31T09:00:00Z'));
    const second = location((await receive(shareForm({}, [photo()])))!);

    expect(await takeSharedFiles(first.searchParams.get('fichiers') ?? '')).toEqual([]);
    expect(await takeSharedFiles(second.searchParams.get('fichiers') ?? '')).toHaveLength(1);
  });

  it('lets every other request through', () => {
    const receive = serviceWorker(fakeCaches());
    expect(receive(new Request(`${ORIGIN}/partager?text=x`))).toBeUndefined();
    expect(receive(new Request(`${ORIGIN}/autre`, { method: 'POST', body: 'x' }))).toBeUndefined();
    expect(
      receive(new Request('https://ailleurs.test/partager', { method: 'POST', body: 'x' })),
    ).toBeUndefined();
  });
});

describe('a share received by the server, no service worker in charge', () => {
  const assets = () => ({ fetch: vi.fn(() => Promise.resolve(new Response('app'))) });

  it('opens the page with its text, its files said lost', async () => {
    const env = { ASSETS: assets() };
    const response = await worker.fetch(
      shareForm({ text: 'Une idée' }, [new File(['jpeg'], 'a.jpg', { type: 'image/jpeg' })]),
      env,
    );
    expect(response.status).toBe(303);
    expect(location(response).href).toBe(`${ORIGIN}/partager?text=Une+id%C3%A9e&perdus=1`);
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it('serves the app for anything else', async () => {
    const env = { ASSETS: assets() };
    const response = await worker.fetch(new Request(`${ORIGIN}/partager?text=x`), env);
    expect(await response.text()).toBe('app');
  });
});
