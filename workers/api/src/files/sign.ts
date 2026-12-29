/**
 * Signed links to the stored files (lot added on 2026-12-29). A picture or a PDF opens from a plain
 * link (an <img>, a new tab), which carries no access token: the link itself says which file, until
 * when, and under which name to download it, signed with HMAC-SHA256 and the Worker's secret
 * FILE_URL_KEY. A link opens one file of one account, for an hour or two.
 */

const encoder = new TextEncoder();
const keys = new Map<string, Promise<CryptoKey>>();

function hmacKey(secret: string): Promise<CryptoKey> {
  let key = keys.get(secret);
  if (!key) {
    key = crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign', 'verify'],
    );
    keys.set(secret, key);
  }
  return key;
}

function toBase64url(bytes: ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/** What is signed: the object, the end of the link, and the name to download under. */
function signed(key: string, expires: number, download: string | null): Uint8Array<ArrayBuffer> {
  return encoder.encode(`${key}\n${expires}\n${download ?? ''}`);
}

/**
 * When a link made now stops opening, in seconds: the end of the next hour. A link stays the same
 * for an hour, so the browser keeps the picture in its cache, and it opens for at least an hour.
 */
export function linkExpiry(nowMs: number): number {
  return Math.ceil(nowMs / 3_600_000) * 3600 + 3600;
}

/** A link to `key` (`<owner>/<file>`) on `base`, the Worker's signed route. */
export async function signFileUrl(
  secret: string,
  base: string,
  key: string,
  expires: number,
  download: string | null = null,
): Promise<string> {
  const signature = await crypto.subtle.sign(
    'HMAC',
    await hmacKey(secret),
    signed(key, expires, download),
  );
  const url = new URL(base);
  url.searchParams.set('key', key);
  url.searchParams.set('exp', String(expires));
  if (download !== null) url.searchParams.set('dl', download);
  url.searchParams.set('sig', toBase64url(signature));
  return url.toString();
}

export interface SignedFile {
  key: string;
  /** The end of the link, in seconds. */
  expires: number;
  download: string | null;
}

/** The file a link opens, or null when it was not signed here or has expired. */
export async function verifyFileUrl(
  secret: string,
  url: URL,
  nowMs: number,
): Promise<SignedFile | null> {
  const key = url.searchParams.get('key') ?? '';
  const expires = Number(url.searchParams.get('exp'));
  const download = url.searchParams.get('dl');
  const signature = fromBase64url(url.searchParams.get('sig') ?? '');
  if (!key || !signature || !Number.isSafeInteger(expires) || expires * 1000 < nowMs) return null;
  // The comparison is the crypto's own, in constant time.
  const valid = await crypto.subtle.verify(
    'HMAC',
    await hmacKey(secret),
    signature,
    signed(key, expires, download),
  );
  return valid ? { key, expires, download } : null;
}
