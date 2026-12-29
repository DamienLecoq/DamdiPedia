/**
 * The stored files of the entries (lot added on 2026-12-29): in R2 (bucket damdipedia-fichiers,
 * binding FILES), 10 GB free, instead of the 1 GB of Supabase Storage. The browser never reaches R2:
 * it sends, reads and links the files through these routes, as the signed-in user. An object is at
 * `<owner id>/<file id>`, the path its row in public.files gives: an account reaches its own folder
 * only.
 *
 * Until each account has moved its files (POST /files/move, asked by the app when it opens), what is
 * not in R2 yet is read from the old storage, with the user's token.
 */
import {
  API_ROUTES,
  fileUrlsRequestSchema,
  MAX_FILE_BYTES,
  storedFileType,
  type ApiConfig,
} from '@damdipedia/shared';
import type { AuthUser } from '../auth';
import type { Env } from '../env';
import { bearerToken, errorBody, json } from '../http';
import type { FileRows } from './rows';
import { linkExpiry, signFileUrl, verifyFileUrl } from './sign';

export interface FileDeps {
  verifyToken(token: string, config: ApiConfig): Promise<AuthUser | null>;
  fileRows(config: ApiConfig, token: string): FileRows;
  now(): number;
}

/** Contents deleted per call: the app calls again while some are left. */
const CLEANUP_BATCH = 100;
/** Objects moved per call, one at a time: a call stays far below the 50 subrequests allowed. */
export const MOVE_BATCH = 5;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROUTES: ReadonlyMap<string, string> = new Map([
  [API_ROUTES.fileUpload, 'POST'],
  [API_ROUTES.fileContent, 'GET'],
  [API_ROUTES.fileUrls, 'POST'],
  [API_ROUTES.fileCleanup, 'POST'],
  [API_ROUTES.fileMove, 'POST'],
]);

const UNAVAILABLE = errorBody(
  'files_unavailable',
  'Le stockage des fichiers n’est pas encore configuré.',
);
const NOT_FOUND = errorBody('not_found', 'Fichier introuvable.');
const BAD_REQUEST = errorBody('bad_request', 'Requête invalide.');

export function isFilePath(pathname: string): boolean {
  return pathname.startsWith('/files/');
}

/** The type a stored file is served with: text in UTF-8, as the app reads and writes it. */
function servedType(contentType: string | undefined): string {
  const type = storedFileType(contentType) ?? 'application/octet-stream';
  return type.startsWith('text/') ? `${type}; charset=utf-8` : type;
}

/** « attachment » with the name, readable by every browser (RFC 6266). */
function attachment(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export async function handleFiles(
  request: Request,
  env: Env,
  config: ApiConfig,
  deps: FileDeps,
  cors: Record<string, string> | null,
): Promise<Response> {
  const url = new URL(request.url);
  const reply = (status: number, body: unknown) => json(status, body, cors ?? undefined);

  // A link of a picture or a PDF: no token, its signature instead.
  if (url.pathname === API_ROUTES.fileSigned) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return reply(405, errorBody('method_not_allowed', 'Méthode non autorisée.'));
    }
    return signedFile(request, url, env, config, deps, reply);
  }

  const method = ROUTES.get(url.pathname);
  if (!method) return reply(404, errorBody('not_found', 'Route inconnue.'));
  if (request.method !== method) {
    return reply(405, errorBody('method_not_allowed', 'Méthode non autorisée.'));
  }
  const token = bearerToken(request);
  const user = token ? await deps.verifyToken(token, config) : null;
  if (!token || !user) return reply(401, errorBody('unauthorized', 'Connexion requise.'));
  const bucket = env.FILES;
  if (!bucket) return reply(503, UNAVAILABLE);
  if (env.FILES_RATE_LIMITER) {
    const { success } = await env.FILES_RATE_LIMITER.limit({ key: user.id });
    if (!success) {
      return reply(429, errorBody('rate_limited', 'Trop de requêtes. Réessaie dans une minute.'));
    }
  }
  const rows = deps.fileRows(config, token);

  switch (url.pathname) {
    case API_ROUTES.fileUpload:
      return upload(request, url, bucket, rows, user, reply);
    case API_ROUTES.fileContent:
      return content(url, bucket, rows, user, cors, reply);
    case API_ROUTES.fileUrls:
      return links(request, url, config, user, deps, reply);
    case API_ROUTES.fileCleanup:
      return cleanUp(bucket, rows, user, reply);
    default:
      return move(bucket, rows, user, reply);
  }
}

type Reply = (status: number, body: unknown) => Response;

/** Stores the content of a file whose row exists, once: a file is never replaced in place. */
async function upload(
  request: Request,
  url: URL,
  bucket: R2Bucket,
  rows: FileRows,
  user: AuthUser,
  reply: Reply,
): Promise<Response> {
  const id = url.searchParams.get('id') ?? '';
  const length = Number(request.headers.get('Content-Length') ?? Number.NaN);
  if (!UUID.test(id) || !Number.isSafeInteger(length) || length < 0) {
    return reply(400, BAD_REQUEST);
  }
  if (length > MAX_FILE_BYTES) {
    return reply(413, errorBody('too_large', 'Ce fichier dépasse 50 Mo.'));
  }
  const row = await rows.find(id);
  if (!row) return reply(404, NOT_FOUND);
  // The row says what the file is; a backup's ZIP gives contents without a type.
  const type = storedFileType(row.mime) ?? storedFileType(request.headers.get('Content-Type'));
  if (!type) return reply(415, errorBody('bad_request', 'Ce genre de fichier n’est pas pris.'));
  const key = `${user.id}/${id}`;
  if (await bucket.head(key)) {
    return reply(409, errorBody('file_exists', 'Ce fichier est déjà stocké.'));
  }
  await bucket.put(key, request.body ?? '', { httpMetadata: { contentType: type } });
  return reply(200, { stored: true });
}

/** The content of one of the user's files, to read its text or put it in an export. */
async function content(
  url: URL,
  bucket: R2Bucket,
  rows: FileRows,
  user: AuthUser,
  cors: Record<string, string> | null,
  reply: Reply,
): Promise<Response> {
  const id = url.searchParams.get('id') ?? '';
  if (!UUID.test(id)) return reply(400, BAD_REQUEST);
  const key = `${user.id}/${id}`;
  const headers: Record<string, string> = {
    ...cors,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  const object = await bucket.get(key);
  if (object) {
    return new Response(object.body, {
      headers: {
        ...headers,
        'Content-Type': servedType(object.httpMetadata?.contentType),
        'Content-Length': String(object.size),
      },
    });
  }
  const legacy = await rows.legacyRead(key);
  if (!legacy) return reply(404, NOT_FOUND);
  return new Response(legacy, { headers: { ...headers, 'Content-Type': servedType(legacy.type) } });
}

/** Signed links to some of the user's files. */
async function links(
  request: Request,
  url: URL,
  config: ApiConfig,
  user: AuthUser,
  deps: FileDeps,
  reply: Reply,
): Promise<Response> {
  const secret = config.FILE_URL_KEY;
  if (!secret) return reply(503, UNAVAILABLE);
  const parsed = fileUrlsRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply(400, BAD_REQUEST);
  const base = `${url.origin}${API_ROUTES.fileSigned}`;
  const expires = linkExpiry(deps.now());
  const urls: Record<string, string> = {};
  for (const file of parsed.data.files) {
    urls[file.id] = await signFileUrl(
      secret,
      base,
      `${user.id}/${file.id}`,
      expires,
      file.download ?? null,
    );
  }
  return reply(200, { urls });
}

/** Opens a file from a signed link: inline, or downloaded under its name. */
async function signedFile(
  request: Request,
  url: URL,
  env: Env,
  config: ApiConfig,
  deps: FileDeps,
  reply: Reply,
): Promise<Response> {
  const bucket = env.FILES;
  const secret = config.FILE_URL_KEY;
  if (!bucket || !secret) return reply(503, UNAVAILABLE);
  const now = deps.now();
  const file = await verifyFileUrl(secret, url, now);
  if (!file) {
    return reply(
      403,
      errorBody('unauthorized', 'Ce lien a expiré. Rouvre la fiche pour le refaire.'),
    );
  }
  const owner = file.key.split('/')[0] ?? '';
  if (env.FILES_RATE_LIMITER) {
    const { success } = await env.FILES_RATE_LIMITER.limit({ key: owner });
    if (!success) {
      return reply(429, errorBody('rate_limited', 'Trop de requêtes. Réessaie dans une minute.'));
    }
  }
  const object = await bucket.get(file.key, { onlyIf: request.headers });
  if (!object) return reply(404, NOT_FOUND);
  const headers = new Headers({
    'Content-Type': servedType(object.httpMetadata?.contentType),
    ETag: object.httpEtag,
    // Kept by the browser while the link lasts: the same link comes back for an hour.
    'Cache-Control': `private, max-age=${Math.max(0, Math.floor(file.expires - now / 1000))}`,
    'Content-Disposition': file.download === null ? 'inline' : attachment(file.download),
    'X-Content-Type-Options': 'nosniff',
  });
  // The browser already has this version (If-None-Match).
  if (!('body' in object)) return new Response(null, { status: 304, headers });
  headers.set('Content-Length', String(object.size));
  return new Response(request.method === 'HEAD' ? null : object.body, { headers });
}

/** Deletes the stored contents of files that went, with their entry or alone. */
async function cleanUp(
  bucket: R2Bucket,
  rows: FileRows,
  user: AuthUser,
  reply: Reply,
): Promise<Response> {
  const queued = (await rows.queued(CLEANUP_BATCH)).filter((row) =>
    row.path.startsWith(`${user.id}/`),
  );
  if (queued.length === 0) return reply(200, { removed: 0 });
  const paths = queued.map((row) => row.path);
  await bucket.delete(paths);
  // A file the move had not reached yet is still in the old storage.
  await rows.legacyRemove(paths);
  await rows.dequeue(queued.map((row) => row.id));
  return reply(200, { removed: queued.length });
}

/** Moves a few of the user's files from the old storage to R2, then deletes them there. */
async function move(
  bucket: R2Bucket,
  rows: FileRows,
  user: AuthUser,
  reply: Reply,
): Promise<Response> {
  const names = await rows.legacyList(user.id, MOVE_BATCH);
  const moved: string[] = [];
  for (const name of names) {
    const path = `${user.id}/${name}`;
    const blob = await rows.legacyRead(path);
    if (!blob) continue;
    const type = storedFileType(blob.type) ?? 'application/octet-stream';
    await bucket.put(path, blob, { httpMetadata: { contentType: type } });
    moved.push(path);
  }
  await rows.legacyRemove(moved);
  return reply(200, { moved: moved.length, left: names.length === MOVE_BATCH });
}
