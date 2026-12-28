/**
 * The user's GitHub token (step 10), kept encrypted in the base: only the Worker, which holds the
 * key (`REPO_TOKEN_KEY`, a Worker secret), can read it. Neither the browser nor a backup sees it.
 * AES-GCM, with the account's id as associated data: a ciphertext copied to another account does
 * not open.
 */

const VERSION = 'v1';

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export class TokenKeyError extends Error {
  constructor() {
    super('REPO_TOKEN_KEY must be 32 bytes in base64');
    this.name = 'TokenKeyError';
  }
}

async function importKey(secret: string): Promise<CryptoKey> {
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = fromBase64(secret.trim());
  } catch {
    throw new TokenKeyError();
  }
  if (raw.length !== 32) throw new TokenKeyError();
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptToken(token: string, secret: string, userId: string): Promise<string> {
  const key = await importKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(userId) },
    key,
    new TextEncoder().encode(token),
  );
  return `${VERSION}:${toBase64(iv)}:${toBase64(new Uint8Array(sealed))}`;
}

/** The token, or null when it does not open (another key, another account, damaged). */
export async function decryptToken(
  sealed: string,
  secret: string,
  userId: string,
): Promise<string | null> {
  const [version, iv, data] = sealed.split(':');
  if (version !== VERSION || !iv || !data) return null;
  try {
    const key = await importKey(secret);
    const opened = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(iv), additionalData: new TextEncoder().encode(userId) },
      key,
      fromBase64(data),
    );
    return new TextDecoder().decode(opened);
  } catch {
    return null;
  }
}
