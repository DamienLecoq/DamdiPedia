// "Partager" → DamdiPedia from another app, with photos or files (step 12, lot 2). The share comes
// as a form sent to /partager (manifest share_target, vite.config.ts): this script, imported by the
// service worker, keeps its files for the page (Cache Storage, read by src/lib/shared-files.ts) and
// opens /partager with the text shared. Without a service worker, the server does the same, files
// lost (worker.ts).
const SHARED_FILES_CACHE = 'damdipedia-shared-files';
/** A share the page never took (the app closed before it opened) is forgotten after a day. */
const SHARED_FILES_KEPT_MS = 24 * 60 * 60 * 1000;

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== 'POST' ||
    url.origin !== self.location.origin ||
    url.pathname !== '/partager'
  ) {
    return;
  }
  event.respondWith(receiveShare(event.request));
});

async function receiveShare(request) {
  const page = new URL('/partager', self.location.origin);
  let files = [];
  try {
    const form = await request.formData();
    for (const name of ['title', 'text', 'url']) {
      const value = form.get(name);
      if (typeof value === 'string' && value.trim() !== '') page.searchParams.set(name, value);
    }
    files = form.getAll('files').filter((file) => typeof file !== 'string' && file.size > 0);
  } catch {
    // An unreadable share: the page says there is nothing to file.
  }
  if (files.length > 0) {
    try {
      const cache = await caches.open(SHARED_FILES_CACHE);
      await forgetOldShares(cache);
      const id = crypto.randomUUID();
      const savedAt = String(Date.now());
      await Promise.all(
        files.map((file, n) => {
          const headers = { 'x-file-name': encodeURIComponent(file.name), 'x-saved-at': savedAt };
          if (file.type) headers['content-type'] = file.type;
          return cache.put(`/__partage/${id}/${n}`, new Response(file, { headers }));
        }),
      );
      page.searchParams.set('fichiers', id);
    } catch {
      // A full disk: the page says the files did not arrive.
      page.searchParams.set('perdus', '1');
    }
  }
  return Response.redirect(page.href, 303);
}

async function forgetOldShares(cache) {
  const before = Date.now() - SHARED_FILES_KEPT_MS;
  for (const request of await cache.keys()) {
    const response = await cache.match(request);
    const savedAt = Number(response ? response.headers.get('x-saved-at') : 0);
    if (!(savedAt >= before)) await cache.delete(request);
  }
}
