import type { ApiConfig } from '@damdipedia/shared';
import type { Deps } from '../app';
import type { Env } from '../env';
import { readerFor } from '../github/account';
import { bearerToken, json } from '../http';
import { answerBody, parseFailure, PROTOCOL_VERSIONS } from './protocol';
import { createMcpServer } from './tools';

/**
 * The connector's HTTP side (spec 9): the MCP endpoint and the metadata that tells Claude where to
 * sign in (OAuth 2.0 Protected Resource Metadata, RFC 9728). Claude calls from its own servers and
 * authenticates with a bearer token, never a cookie: any origin may call.
 */

export const MCP_PATH = '/mcp';
const METADATA_PATHS: ReadonlySet<string> = new Set([
  '/.well-known/oauth-protected-resource',
  `/.well-known/oauth-protected-resource${MCP_PATH}`,
]);
const MAX_BODY = 1_000_000;

const OPEN_CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
  'Access-Control-Max-Age': '86400',
};

export function isMcpPath(pathname: string): boolean {
  return pathname === MCP_PATH || METADATA_PATHS.has(pathname);
}

/** The app's address: the first origin allowed, where the links Claude cites lead. */
export function appUrl(config: ApiConfig): string {
  return (config.ALLOWED_ORIGINS[0] ?? '').replace(/\/+$/, '');
}

function reply(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return json(status, body, { ...OPEN_CORS, ...headers });
}

export async function handleMcp(
  request: Request,
  env: Env,
  config: ApiConfig,
  deps: Deps,
): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: OPEN_CORS });
  const url = new URL(request.url);
  const resource = `${url.origin}${MCP_PATH}`;

  if (METADATA_PATHS.has(url.pathname)) {
    if (request.method !== 'GET')
      return reply(405, { error: 'method_not_allowed' }, { Allow: 'GET' });
    return reply(200, {
      resource,
      resource_name: 'DamdiPedia',
      authorization_servers: [`${config.SUPABASE_URL}/auth/v1`],
      bearer_methods_supported: ['header'],
      scopes_supported: ['openid', 'email', 'profile'],
    });
  }

  // Stateless: no stream to open (GET) nor session to end (DELETE).
  if (request.method !== 'POST') {
    return reply(405, { error: 'method_not_allowed' }, { Allow: 'POST' });
  }

  const token = bearerToken(request);
  const user = token ? await deps.verifyMcpToken(token, config) : null;
  if (!token || !user) {
    const metadata = `${url.origin}/.well-known/oauth-protected-resource${MCP_PATH}`;
    return reply(
      401,
      { error: 'invalid_token', error_description: 'Connexion à DamdiPedia requise.' },
      {
        'WWW-Authenticate': `Bearer resource_metadata="${metadata}"${token ? ', error="invalid_token"' : ''}`,
      },
    );
  }

  const version = request.headers.get('MCP-Protocol-Version');
  if (version && !(PROTOCOL_VERSIONS as readonly string[]).includes(version)) {
    return reply(400, { error: 'unsupported_protocol_version', supported: PROTOCOL_VERSIONS });
  }

  const { success } = await env.MCP_RATE_LIMITER.limit({ key: user.id });
  if (!success) {
    return reply(
      429,
      { error: 'rate_limited', error_description: 'Trop de requêtes.' },
      {
        'Retry-After': '60',
      },
    );
  }

  const length = Number(request.headers.get('Content-Length') ?? '0');
  if (length > MAX_BODY) return reply(413, { error: 'too_large' });
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return reply(413, { error: 'too_large' });
    body = JSON.parse(text);
  } catch {
    return reply(400, parseFailure());
  }

  const store = deps.createStore(config, token);
  const server = createMcpServer({
    store,
    appUrl: appUrl(config),
    now: () => new Date(),
    newId: deps.newId,
    repos: readerFor(deps.repos, store, config, user.id),
    ai: () => deps.createAi(config),
  });
  const answer = await answerBody(body, server);
  if (answer === null) return new Response(null, { status: 202, headers: OPEN_CORS });
  return reply(200, answer);
}
