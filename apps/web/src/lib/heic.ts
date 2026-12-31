/**
 * Photos in HEIC, the format many phones take them in: Chrome, Edge and Firefox do not read it. The
 * app turns them into JPEG as they are chosen, on the device, so that every screen shows them and
 * the AI reads them. The decoder (libheif, 1.5 MB) is loaded the first time one comes, in a worker.
 */

export interface HeicRequest {
  file: File;
  longestSide: number;
}
export type HeicAnswer = { jpeg: Blob } | { problem: string };

/** The extensions of these photos, for the file pickers: a browser may not know them as pictures. */
export const HEIC_EXTENSIONS = ['.heic', '.heif'] as const;

/** The kinds of file (« brands ») these photos say they are, after « ftyp ». */
const BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);

/**
 * Is it a photo in HEIC? By its type or its name; or by its first bytes, for a photo renamed or
 * shared under another name.
 */
export async function isHeic(file: File): Promise<boolean> {
  if (/^image\/hei[cf]\b/i.test(file.type) || /\.hei[cf]$/i.test(file.name.trim())) return true;
  try {
    const start = String.fromCharCode(...new Uint8Array(await file.slice(4, 12).arrayBuffer()));
    return start.startsWith('ftyp') && BRANDS.has(start.slice(4));
  } catch {
    return false;
  }
}

/**
 * A HEIC photo in JPEG, `longestSide` pixels at most on its longest side. Throws when it cannot be
 * read. One worker per photo, stopped at the end: a phone gets the memory of a large photo back.
 */
export async function heicToJpeg(file: File, longestSide: number): Promise<Blob> {
  const worker = new Worker(new URL('./heic.worker.ts', import.meta.url), { type: 'module' });
  try {
    const answer = await new Promise<HeicAnswer>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<HeicAnswer>) => resolve(event.data);
      worker.onerror = (event) => reject(new Error(event.message || 'HEIC worker'));
      const request: HeicRequest = { file, longestSide };
      worker.postMessage(request);
    });
    if ('problem' in answer) throw new Error(answer.problem);
    return answer.jpeg;
  } finally {
    worker.terminate();
  }
}
