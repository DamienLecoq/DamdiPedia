import {
  API_ROUTES,
  apiEnvSchema,
  ConfigError,
  librarianFileRequestSchema,
  parseConfig,
  type AiProvider,
  type AiTestResponse,
  type ApiConfig,
  type ApiErrorCode,
} from '@damdipedia/shared';
import { AiQuotaError } from './ai/errors';
import type { AuthUser } from './auth';
import type { Env } from './env';
import { bearerToken, corsHeaders, errorBody, json } from './http';
import { fileCaptureWithAi, LibrarianError, logUsage } from './librarian/file';
import { StoreError, type LibrarianStore } from './librarian/store';

export interface Deps {
  verifyToken(token: string, config: ApiConfig): Promise<AuthUser | null>;
  createAi(config: ApiConfig): AiProvider;
  /** Reads and writes the base as the user whose token it is. */
  createStore(config: ApiConfig, token: string): LibrarianStore;
  newId: () => string;
}

const AI_TEST_PROMPT =
  'Réponds en une phrase courte, en français : bonjour, est-ce que tu me reçois ?';

const KEPT = 'Ta capture est gardée dans « À ranger ».';

const LIBRARIAN_ERRORS: Record<
  LibrarianError['code'] | StoreError['code'],
  { status: number; code: ApiErrorCode; message: string }
> = {
  not_found: { status: 404, code: 'not_found', message: 'Capture introuvable.' },
  capture_filed: { status: 409, code: 'capture_filed', message: 'Cette capture est déjà rangée.' },
  capture_changed: {
    status: 409,
    code: 'capture_changed',
    message: 'Le texte a changé pendant le rangement. Relance le rangement.',
  },
  needs_a_space: {
    status: 409,
    code: 'needs_a_space',
    message: 'Crée d’abord un espace : chaque séance se range dans un espace.',
  },
  bad_answer: {
    status: 502,
    code: 'ai_error',
    message: `L’IA a répondu de travers. Réessaie, ou range-la toi-même. ${KEPT}`,
  },
  unknown: {
    status: 500,
    code: 'server_error',
    message: `Le rangement a échoué. Réessaie plus tard. ${KEPT}`,
  },
};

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

  if (pathname !== API_ROUTES.aiTest && pathname !== API_ROUTES.librarianFile) {
    return reply(404, errorBody('not_found', 'Route inconnue.'));
  }

  // The AI routes: signed in, POST, and rate limited per user (spec 12).
  if (request.method !== 'POST') {
    return reply(405, errorBody('method_not_allowed', 'Méthode non autorisée.'));
  }
  const token = bearerToken(request);
  const user = token ? await deps.verifyToken(token, config) : null;
  if (!token || !user) return reply(401, errorBody('unauthorized', 'Connexion requise.'));

  const { success } = await env.AI_RATE_LIMITER.limit({ key: user.id });
  if (!success) {
    return reply(429, errorBody('rate_limited', 'Trop de requêtes. Réessaie dans une minute.'));
  }

  const store = deps.createStore(config, token);

  if (pathname === API_ROUTES.aiTest) {
    try {
      const result = await deps.createAi(config).generateText({ prompt: AI_TEST_PROMPT });
      await logUsage(store, {
        feature: 'ai_test',
        model: result.model,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        ok: true,
      });
      const body: AiTestResponse = { text: result.text, model: result.model };
      return reply(200, body);
    } catch (error) {
      await logUsage(store, {
        feature: 'ai_test',
        model: config.GEMINI_MODEL,
        inputTokens: 0,
        outputTokens: 0,
        ok: false,
      });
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

  const input = librarianFileRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    return reply(400, errorBody('bad_request', 'Requête invalide.'));
  }
  try {
    const body = await fileCaptureWithAi(
      { ai: deps.createAi(config), store, model: config.GEMINI_MODEL, newId: deps.newId },
      input.data,
    );
    return reply(200, body);
  } catch (error) {
    if (error instanceof AiQuotaError) {
      return reply(
        429,
        errorBody('ai_quota', `Quota IA du jour atteint (retour vers 9 h). ${KEPT}`),
      );
    }
    if (error instanceof LibrarianError || error instanceof StoreError) {
      const known = LIBRARIAN_ERRORS[error.code];
      if (known.status >= 500) console.error('Librarian failed', error.code, error.message);
      return reply(known.status, errorBody(known.code, known.message));
    }
    console.error('Librarian call failed', error instanceof Error ? error.message : error);
    return reply(502, errorBody('ai_error', `L’IA n’a pas répondu. Réessaie plus tard. ${KEPT}`));
  }
}
