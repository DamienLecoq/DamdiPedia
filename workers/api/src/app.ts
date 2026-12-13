import {
  API_ROUTES,
  apiEnvSchema,
  ConfigError,
  parseConfig,
  type AiProvider,
  type AiTestResponse,
  type ApiConfig,
} from '@damdipedia/shared';
import { AiQuotaError } from './ai/errors';
import type { AuthUser } from './auth';
import type { Env } from './env';
import { bearerToken, corsHeaders, errorBody, json } from './http';

export interface Deps {
  verifyToken(token: string, config: ApiConfig): Promise<AuthUser | null>;
  createAi(config: ApiConfig): AiProvider;
}

const AI_TEST_PROMPT =
  'Réponds en une phrase courte, en français : bonjour, est-ce que tu me reçois ?';

export async function handleRequest(request: Request, env: Env, deps: Deps): Promise<Response> {
  let config: ApiConfig;
  try {
    config = parseConfig(apiEnvSchema, env, 'api');
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      return json(500, errorBody('config_missing', error.message));
    }
    throw error;
  }

  const origin = request.headers.get('Origin');
  const cors = corsHeaders(origin, config.ALLOWED_ORIGINS);
  if (origin && !cors) {
    return json(403, errorBody('forbidden_origin', 'Origine non autorisée.'));
  }
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors ?? {} });
  }
  const reply = (status: number, body: unknown) => json(status, body, cors ?? undefined);

  const { pathname } = new URL(request.url);

  if (pathname === API_ROUTES.health) {
    if (request.method !== 'GET') {
      return reply(405, errorBody('method_not_allowed', 'Méthode non autorisée.'));
    }
    return reply(200, { ok: true });
  }

  if (pathname === API_ROUTES.aiTest) {
    if (request.method !== 'POST') {
      return reply(405, errorBody('method_not_allowed', 'Méthode non autorisée.'));
    }
    const token = bearerToken(request);
    const user = token ? await deps.verifyToken(token, config) : null;
    if (!user) return reply(401, errorBody('unauthorized', 'Connexion requise.'));

    const { success } = await env.AI_RATE_LIMITER.limit({ key: user.id });
    if (!success) {
      return reply(429, errorBody('rate_limited', 'Trop de requêtes. Réessaie dans une minute.'));
    }

    try {
      const result = await deps.createAi(config).generateText({ prompt: AI_TEST_PROMPT });
      const body: AiTestResponse = { text: result.text, model: result.model };
      return reply(200, body);
    } catch (error) {
      if (error instanceof AiQuotaError) {
        return reply(
          429,
          errorBody('ai_quota', 'Quota IA du jour atteint (retour vers 9 h). Réessaie plus tard.'),
        );
      }
      console.error('AI test call failed', error instanceof Error ? error.message : error);
      return reply(502, errorBody('ai_error', 'L’IA n’a pas répondu. Réessaie plus tard.'));
    }
  }

  return reply(404, errorBody('not_found', 'Route inconnue.'));
}
