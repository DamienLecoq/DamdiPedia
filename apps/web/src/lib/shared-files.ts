/**
 * The files another app shared (step 12, lot 2), as the service worker keeps them for the page
 * (public/share-target.js): in Cache Storage, under /__partage/<share>/<n>, their name and type in
 * the headers. Taken once: read, then forgotten.
 */

export const SHARED_FILES_CACHE = 'damdipedia-shared-files';
/** The address of /partager names the share whose files wait. */
export const SHARED_FILES_PARAM = 'fichiers';
/** The address of /partager says files were shared and did not arrive. */
export const LOST_FILES_PARAM = 'perdus';

/** The files of a share, in the order they were shared; none when they are gone. */
export async function takeSharedFiles(shareId: string): Promise<File[]> {
  if (typeof caches === 'undefined') return [];
  try {
    const cache = await caches.open(SHARED_FILES_CACHE);
    const prefix = `/__partage/${shareId}/`;
    const place = (request: Request) => new URL(request.url).pathname;
    const requests = (await cache.keys())
      .filter((request) => place(request).startsWith(prefix))
      .sort(
        (a, b) => Number(place(a).slice(prefix.length)) - Number(place(b).slice(prefix.length)),
      );
    const files: File[] = [];
    for (const request of requests) {
      const response = await cache.match(request);
      if (response) {
        files.push(
          new File([await response.blob()], fileName(response), {
            type: response.headers.get('content-type') ?? '',
          }),
        );
      }
      await cache.delete(request);
    }
    return files;
  } catch {
    return [];
  }
}

function fileName(response: Response): string {
  try {
    return decodeURIComponent(response.headers.get('x-file-name') ?? '');
  } catch {
    return '';
  }
}
