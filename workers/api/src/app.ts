import {
  API_ROUTES,
  apiEnvSchema,
  checkGithubToken,
  coachPathRequestSchema,
  ConfigError,
  entryAiRequestSchema,
  githubRepoRequestSchema,
  meaningSearchRequestSchema,
  type MeaningSearchResponse,
  githubTokenRequestSchema,
  librarianFileRequestSchema,
  memoryAskRequestSchema,
  youtubePlaylistId,
  youtubePlaylistRequestSchema,
  parseConfig,
  readGithubRepo,
  setupProposalRequestSchema,
  typeContentsRequestSchema,
  setupQuestionsRequestSchema,
  sourcePathRequestSchema,
  TRANSCRIBE_MAX_BYTES,
  TRANSCRIBE_MAX_S,
  TRANSCRIBE_MIME_TYPES,
  TRANSCRIBE_TOPIC_MAX,
  trainingCorrectRequestSchema,
  trainingGenerateRequestSchema,
  transcribeVideoRequestSchema,
  youtubeVideosRequestSchema,
  type AiProvider,
  type AiTestResponse,
  type ApiConfig,
  type ApiErrorCode,
  type MemoryEvent,
} from '@damdipedia/shared';
import { AiQuotaError, isTransientAiError } from './ai/errors';
import type { GeminiOptions } from './ai/gemini';
import type { AuthUser } from './auth';
import { githubTokenOf, readerFor } from './github/account';
import { GITHUB_USER_AGENT, type RepoReader } from './github/repos';
import { encryptToken, TokenKeyError } from './github/token';
import { YoutubeError, type PlaylistReader } from './youtube/playlist';
import type { VideoReader } from './youtube/videos';
import { proposePath } from './coach/path';
import { buildSourcePath } from './coach/source-path';
import { EntryAiError } from './entry/ask';
import { enrichEntry } from './entry/enrich';
import { rewriteEntry } from './entry/rewrite';
import type { Env } from './env';
import { bearerToken, corsHeaders, errorBody, json, whenReady } from './http';
import { handleFiles, isFilePath } from './files/route';
import { createFileRows, type FileRows } from './files/rows';
import { fileCaptureWithAi, LibrarianError } from './librarian/file';
import type { FetchPage } from './librarian/pages';
import { StoreError, type LibrarianStore } from './librarian/store';
import { searchByMeaning } from './search/meaning';
import { handleMcp, isMcpPath } from './mcp/route';
import { askMemory, MemoryError } from './memory/ask';
import {
  askSetupQuestions,
  proposeSetup,
  proposeTypeContents,
  SetupError,
  TypeNotFoundError,
} from './setup/run';
import { correctTraining, TrainingCorrectError } from './training/correct';
import { generateTraining } from './training/generate';
import {
  EXACT_VIDEO_MODELS,
  transcribeChunk,
  TranscribeError,
  transcribeVideo,
  type VideoWatcher,
} from './transcribe/transcribe';
import { logUsage } from './usage';

export type AiOptions = Partial<Pick<GeminiOptions, 'model' | 'timeoutMs' | 'retryDelays'>>;

export interface Deps {
  verifyToken(token: string, config: ApiConfig): Promise<AuthUser | null>;
  /** A token given to Claude by the OAuth server (the connector, spec 9). */
  verifyMcpToken(token: string, config: ApiConfig): Promise<AuthUser | null>;
  /** The app's model, unless a task names another one, and how long to wait for it. */
  createAi(config: ApiConfig, options?: AiOptions): AiProvider;
  /** Reads and writes the base as the user whose token it is; `files`, the stored files. */
  createStore(config: ApiConfig, token: string, files?: R2Bucket): LibrarianStore;
  newId: () => string;
  /** Files of the repos of the base, read on demand (step 4 lot 3). */
  repos: RepoReader;
  /** GitHub's API, with the user's token (step 10). */
  github: typeof fetch;
  /** YouTube playlists, read with the YouTube Data API (step 4 lot 3). */
  readPlaylist: PlaylistReader;
  /** YouTube videos, read before their transcript (lot added to step 4). */
  readVideos: VideoReader;
  /** The rows of the files and their old storage, as the user (lot added on 2026-12-29). */
  fileRows?: (config: ApiConfig, token: string) => FileRows;
  /** The time, in milliseconds: the links to files last until a given time. */
  now?: () => number;
  /** The pages of the links of a capture, read by the Librarian (plan, line 54). */
  fetchPage?: FetchPage;
}

type Reply = (status: number, body: unknown) => Response;

interface Failure {
  status: number;
  code: ApiErrorCode;
  message: string;
}

/** What a route of the AI needs: the user's request, the configuration and the user's base. */
interface RouteContext {
  request: Request;
  cors: Record<string, string> | null;
  config: ApiConfig;
  deps: Deps;
  user: AuthUser;
  store: LibrarianStore;
  reply: Reply;
}

const AI_ROUTES: ReadonlySet<string> = new Set([
  API_ROUTES.aiTest,
  API_ROUTES.librarianFile,
  API_ROUTES.setupQuestions,
  API_ROUTES.setupProposal,
  API_ROUTES.typeContents,
  API_ROUTES.enrichEntry,
  API_ROUTES.rewriteEntry,
  API_ROUTES.coachPath,
  API_ROUTES.memoryAsk,
  API_ROUTES.youtubePlaylist,
  API_ROUTES.sourcePath,
  API_ROUTES.trainingGenerate,
  API_ROUTES.trainingCorrect,
  API_ROUTES.transcribe,
  API_ROUTES.youtubeVideos,
  API_ROUTES.transcribeVideo,
  API_ROUTES.githubToken,
  API_ROUTES.githubRepo,
  API_ROUTES.searchMeaning,
]);

const AI_TEST_PROMPT =
  'Réponds en une phrase courte, en français : bonjour, est-ce que tu me reçois ?';

const QUOTA = 'Quota IA du jour atteint (retour vers 9 h).';

/**
 * The quota of the day waits for the next morning; the quota of the minute is only "too many
 * calls": the app then offers to try again (code rate_limited, like the Worker's own limit).
 */
function quotaFailure(error: AiQuotaError, then: string): Failure {
  if (error.period === 'minute') {
    return {
      status: 429,
      code: 'rate_limited',
      message: `Trop de demandes à l’IA en ce moment. Réessaie dans une minute. ${then}`.trim(),
    };
  }
  return { status: 429, code: 'ai_quota', message: `${QUOTA} ${then}`.trim() };
}

function quotaReply(reply: Reply, error: AiQuotaError, then: string): Response {
  const failure = quotaFailure(error, then);
  return reply(failure.status, errorBody(failure.code, failure.message));
}
/**
 * Any other failure of the AI: busy or too slow (503, 504, no answer within 90 s), which passes
 * with time, or a refused call (to look up in the logs). `then` says what to do next.
 */
function aiFailure(error: unknown, then: string): Failure {
  if (isTransientAiError(error)) {
    return {
      status: 503,
      code: 'ai_busy',
      message: `L’IA est surchargée ou trop lente en ce moment. ${then}`,
    };
  }
  return { status: 502, code: 'ai_error', message: `L’IA n’a pas répondu. ${then}` };
}

function aiFailureReply(reply: Reply, error: unknown, then: string): Response {
  const failure = aiFailure(error, then);
  return reply(failure.status, errorBody(failure.code, failure.message));
}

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
  // Not met when filing: the proposals of Claude only.
  proposal_decided: {
    status: 409,
    code: 'server_error',
    message: `Le rangement a échoué. Réessaie plus tard. ${KEPT}`,
  },
  invalid: {
    status: 500,
    code: 'server_error',
    message: `Le rangement a échoué. Réessaie plus tard. ${KEPT}`,
  },
};

const BAD_REQUEST = errorBody('bad_request', 'Requête invalide.');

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

  // The connector for Claude: its own authentication, open to any origin (a bearer token only).
  if (isMcpPath(new URL(request.url).pathname)) return handleMcp(request, env, config, deps);

  const origin = request.headers.get('Origin');
  const cors = corsHeaders(origin, config.ALLOWED_ORIGINS);
  if (origin && !cors) {
    return json(403, errorBody('forbidden_origin', 'Origine non autorisée.'));
  }
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors ?? {} });
  }
  const reply: Reply = (status, body) => json(status, body, cors ?? undefined);

  const { pathname } = new URL(request.url);

  if (pathname === API_ROUTES.health) {
    if (request.method !== 'GET') {
      return reply(405, errorBody('method_not_allowed', 'Méthode non autorisée.'));
    }
    return reply(200, { ok: true });
  }

  // The stored files: sent, read and linked as the user, with their own rate limit.
  if (isFilePath(pathname)) {
    return handleFiles(
      request,
      env,
      config,
      {
        verifyToken: (token, settings) => deps.verifyToken(token, settings),
        fileRows: deps.fileRows ?? createFileRows,
        now: deps.now ?? (() => Date.now()),
      },
      cors,
    );
  }

  if (!AI_ROUTES.has(pathname)) {
    return reply(404, errorBody('not_found', 'Route inconnue.'));
  }

  // The other routes (the AI's, and GitHub's): signed in, POST, and rate limited per user (spec 12).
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

  const context: RouteContext = {
    request,
    cors,
    config,
    deps,
    user,
    store: deps.createStore(config, token, env.FILES),
    reply,
  };
  switch (pathname) {
    case API_ROUTES.aiTest:
      return aiTest(context);
    case API_ROUTES.librarianFile:
      return fileWithAi(context);
    case API_ROUTES.enrichEntry:
    case API_ROUTES.rewriteEntry:
      return entryAi(pathname, context);
    case API_ROUTES.coachPath:
      return coachPath(context);
    case API_ROUTES.sourcePath:
      return sourcePath(context);
    case API_ROUTES.trainingGenerate:
      return trainingGenerate(context);
    case API_ROUTES.trainingCorrect:
      return trainingCorrect(context);
    case API_ROUTES.memoryAsk:
      return memoryAsk(context);
    case API_ROUTES.youtubePlaylist:
      return youtubePlaylist(context);
    case API_ROUTES.transcribe:
      return transcribe(context);
    case API_ROUTES.youtubeVideos:
      return youtubeVideos(context);
    case API_ROUTES.transcribeVideo:
      return transcribeYoutube(context);
    case API_ROUTES.githubToken:
      return githubToken(context);
    case API_ROUTES.githubRepo:
      return githubRepo(context);
    case API_ROUTES.searchMeaning:
      return searchMeaning(context);
    default:
      return spaceSetup(pathname, context);
  }
}

async function aiTest({ config, deps, store, reply }: RouteContext): Promise<Response> {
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
    if (error instanceof AiQuotaError) return quotaReply(reply, error, 'Réessaie plus tard.');
    console.error('AI test call failed', error instanceof Error ? error.message : error);
    return aiFailureReply(reply, error, 'Réessaie plus tard.');
  }
}

/** The Librarian files a capture (spec 6.1 and 8.5). */
async function fileWithAi({
  request,
  config,
  deps,
  store,
  reply,
}: RouteContext): Promise<Response> {
  const input = librarianFileRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply(400, BAD_REQUEST);
  try {
    const body = await fileCaptureWithAi(
      {
        ai: deps.createAi(config),
        store,
        model: config.GEMINI_MODEL,
        newId: deps.newId,
        fetchPage: deps.fetchPage,
      },
      input.data,
    );
    return reply(200, body);
  } catch (error) {
    if (error instanceof AiQuotaError) return quotaReply(reply, error, KEPT);
    if (error instanceof LibrarianError || error instanceof StoreError) {
      const known = LIBRARIAN_ERRORS[error.code];
      if (known.status >= 500) console.error('Librarian failed', error.code, error.message);
      return reply(known.status, errorBody(known.code, known.message));
    }
    console.error('Librarian call failed', error instanceof Error ? error.message : error);
    return aiFailureReply(reply, error, `Réessaie plus tard. ${KEPT}`);
  }
}

const UNCHANGED_TYPE = 'Ton type n’a pas changé.';

/** Guided creation of a space (spec 6.2): the questions, then the proposal; and the blocks of a type. */
async function spaceSetup(
  pathname: string,
  { request, config, deps, store, reply }: RouteContext,
): Promise<Response> {
  const body: unknown = await request.json().catch(() => null);
  const setup = { ai: deps.createAi(config), store, model: config.GEMINI_MODEL };
  try {
    if (pathname === API_ROUTES.typeContents) {
      const input = typeContentsRequestSchema.safeParse(body);
      if (!input.success) return reply(400, BAD_REQUEST);
      try {
        return reply(200, await proposeTypeContents(setup, input.data));
      } catch (error) {
        if (error instanceof TypeNotFoundError) {
          return reply(404, errorBody('not_found', 'Ce type n’existe plus.'));
        }
        if (error instanceof AiQuotaError) return quotaReply(reply, error, UNCHANGED_TYPE);
        if (error instanceof SetupError) {
          return reply(502, errorBody('ai_error', `L’IA a répondu de travers. ${UNCHANGED_TYPE}`));
        }
        if (error instanceof StoreError) throw error;
        console.error('Type blocks call failed', error instanceof Error ? error.message : error);
        return aiFailureReply(reply, error, `Réessaie plus tard. ${UNCHANGED_TYPE}`);
      }
    }
    if (pathname === API_ROUTES.setupQuestions) {
      const input = setupQuestionsRequestSchema.safeParse(body);
      if (!input.success) return reply(400, BAD_REQUEST);
      return reply(200, await askSetupQuestions(setup, input.data));
    }
    const input = setupProposalRequestSchema.safeParse(body);
    if (!input.success) return reply(400, BAD_REQUEST);
    return reply(200, await proposeSetup(setup, input.data));
  } catch (error) {
    if (error instanceof AiQuotaError) {
      return quotaReply(
        reply,
        error,
        error.period === 'minute'
          ? 'Ou commence vide.'
          : 'Commence vide : tu ajouteras tes types plus tard.',
      );
    }
    if (error instanceof SetupError) {
      return reply(
        502,
        errorBody('ai_error', 'L’IA a répondu de travers. Réessaie, ou commence vide.'),
      );
    }
    if (error instanceof StoreError) {
      console.error('Space setup failed', error.code, error.message);
      return reply(
        500,
        errorBody('server_error', 'La création guidée a échoué. Réessaie, ou commence vide.'),
      );
    }
    console.error('Space setup call failed', error instanceof Error ? error.message : error);
    return aiFailureReply(reply, error, 'Réessaie, ou commence vide.');
  }
}

const UNCHANGED = 'Ta fiche n’a pas changé.';

const ENTRY_AI_ERRORS: Record<
  EntryAiError['code'],
  { status: number; code: ApiErrorCode; message: string }
> = {
  not_found: { status: 404, code: 'not_found', message: 'Fiche introuvable.' },
  not_enrichable: {
    status: 400,
    code: 'bad_request',
    message: 'Étoffer ne s’applique pas à ce genre de fiche.',
  },
  not_rewritable: {
    status: 409,
    code: 'not_rewritable',
    message:
      'Ce texte ne se réécrit pas : il est vide, très court ou très long, ou il contient du code, un tableau ou un encadré.',
  },
  bad_answer: {
    status: 502,
    code: 'ai_error',
    message: `L’IA a répondu de travers. Réessaie. ${UNCHANGED}`,
  },
  no_exercises: {
    status: 422,
    code: 'bad_request',
    message: 'Je n’ai trouvé aucun exercice dans ces pages du fichier. Essaie d’autres pages.',
  },
};

/** Étoffer (spec 6.5) and "Réécrire proprement" (spec P6) on one entry. */
async function entryAi(
  pathname: string,
  { request, config, deps, store, reply }: RouteContext,
): Promise<Response> {
  const input = entryAiRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply(400, BAD_REQUEST);
  const entryDeps = {
    ai: deps.createAi(config),
    store,
    model: config.GEMINI_MODEL,
    newId: deps.newId,
  };
  try {
    const body =
      pathname === API_ROUTES.enrichEntry
        ? await enrichEntry(entryDeps, input.data)
        : await rewriteEntry(entryDeps, input.data);
    return reply(200, body);
  } catch (error) {
    if (error instanceof AiQuotaError) return quotaReply(reply, error, UNCHANGED);
    if (error instanceof EntryAiError) {
      const known = ENTRY_AI_ERRORS[error.code];
      return reply(known.status, errorBody(known.code, known.message));
    }
    if (error instanceof StoreError) {
      if (error.code === 'not_found') {
        return reply(404, errorBody('not_found', ENTRY_AI_ERRORS.not_found.message));
      }
      console.error('Entry AI failed', error.code, error.message);
      return reply(
        500,
        errorBody('server_error', `L’enregistrement a échoué. Réessaie plus tard.`),
      );
    }
    console.error('Entry AI call failed', error instanceof Error ? error.message : error);
    return aiFailureReply(reply, error, `Réessaie plus tard. ${UNCHANGED}`);
  }
}

const NOTHING_CHANGED = 'Rien n’a changé dans ta compétence.';

/** The Coach's path for one skill (spec 6.4, mode base_general): proposed, nothing stored. */
async function coachPath({ request, config, deps, store, reply }: RouteContext): Promise<Response> {
  const input = coachPathRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply(400, BAD_REQUEST);
  try {
    const body = await proposePath(
      { ai: deps.createAi(config), store, model: config.GEMINI_MODEL, newId: deps.newId },
      input.data,
    );
    return reply(200, body);
  } catch (error) {
    if (error instanceof AiQuotaError) return quotaReply(reply, error, NOTHING_CHANGED);
    if (error instanceof EntryAiError) {
      if (error.code === 'bad_answer') {
        return reply(
          502,
          errorBody('ai_error', `L’IA a répondu de travers. Réessaie. ${NOTHING_CHANGED}`),
        );
      }
      return reply(404, errorBody('not_found', 'Compétence introuvable.'));
    }
    if (error instanceof StoreError) {
      if (error.code === 'not_found') {
        return reply(404, errorBody('not_found', 'Compétence introuvable.'));
      }
      console.error('Coach path failed', error.code, error.message);
      return reply(500, errorBody('server_error', 'Le parcours a échoué. Réessaie plus tard.'));
    }
    console.error('Coach path call failed', error instanceof Error ? error.message : error);
    return aiFailureReply(reply, error, `Réessaie plus tard. ${NOTHING_CHANGED}`);
  }
}

const NOTHING_CREATED = 'Rien n’a été créé.';

/**
 * A path of skills built from a source (step 4, added lot, mode base_general): proposed, nothing
 * stored. A long source takes several calls to the AI.
 */
async function sourcePath({
  request,
  config,
  deps,
  store,
  reply,
}: RouteContext): Promise<Response> {
  const input = sourcePathRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply(400, BAD_REQUEST);
  const missing = () => reply(404, errorBody('not_found', 'Source ou espace introuvable.'));
  try {
    const body = await buildSourcePath(
      { ai: deps.createAi(config), store, model: config.GEMINI_MODEL, newId: deps.newId },
      input.data,
    );
    return reply(200, body);
  } catch (error) {
    if (error instanceof AiQuotaError) return quotaReply(reply, error, NOTHING_CREATED);
    if (error instanceof EntryAiError) {
      if (error.code === 'bad_answer') {
        return reply(
          502,
          errorBody('ai_error', `L’IA a répondu de travers. Réessaie. ${NOTHING_CREATED}`),
        );
      }
      if (error.code === 'not_enrichable') {
        return reply(
          400,
          errorBody(
            'bad_request',
            'Rien à lire ici : il faut une playlist importée, un PDF, un PowerPoint ou un texte dont la lecture est finie, ou un cours transcrit.',
          ),
        );
      }
      return missing();
    }
    if (error instanceof StoreError) {
      if (error.code === 'not_found') return missing();
      console.error('Source path failed', error.code, error.message);
      return reply(500, errorBody('server_error', 'Le parcours a échoué. Réessaie plus tard.'));
    }
    console.error('Source path call failed', error instanceof Error ? error.message : error);
    return aiFailureReply(reply, error, `Réessaie plus tard. ${NOTHING_CREATED}`);
  }
}

const NO_TRAINING = 'Aucun entraînement n’a été créé.';

/**
 * A training written by the AI (step 5 lot 2, spec 6.6): proposed, nothing stored. The app starts
 * it with the exercises given.
 */
async function trainingGenerate({
  request,
  config,
  deps,
  store,
  reply,
}: RouteContext): Promise<Response> {
  const input = trainingGenerateRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply(400, BAD_REQUEST);
  const missing = () => reply(404, errorBody('not_found', 'Compétence ou fiche introuvable.'));
  try {
    const body = await generateTraining(
      { ai: deps.createAi(config), store, model: config.GEMINI_MODEL, newId: deps.newId },
      input.data,
    );
    return reply(200, body);
  } catch (error) {
    if (error instanceof AiQuotaError) return quotaReply(reply, error, NO_TRAINING);
    if (error instanceof EntryAiError) {
      if (error.code === 'bad_answer') {
        return reply(
          502,
          errorBody('ai_error', `L’IA a répondu de travers. Réessaie. ${NO_TRAINING}`),
        );
      }
      if (error.code === 'no_exercises') {
        const known = ENTRY_AI_ERRORS.no_exercises;
        return reply(known.status, errorBody(known.code, known.message));
      }
      return missing();
    }
    if (error instanceof StoreError) {
      if (error.code === 'not_found') return missing();
      console.error('Training failed', error.code, error.message);
      return reply(
        500,
        errorBody('server_error', 'L’entraînement n’a pas pu être préparé. Réessaie plus tard.'),
      );
    }
    console.error('Training call failed', error instanceof Error ? error.message : error);
    return aiFailureReply(reply, error, `Réessaie plus tard. ${NO_TRAINING}`);
  }
}

const ANSWERS_KEPT = 'Tes réponses sont gardées.';

/**
 * « Corriger mes réponses » (step 5 lot 3, spec 8.10): the open answers of a training, with the
 * photos of the paper, corrected in one call. Nothing is stored: the app keeps the corrections.
 */
async function trainingCorrect({
  request,
  config,
  deps,
  store,
  reply,
}: RouteContext): Promise<Response> {
  const input = trainingCorrectRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply(400, BAD_REQUEST);
  try {
    const body = await correctTraining(
      { ai: deps.createAi(config), store, model: config.GEMINI_MODEL, newId: deps.newId },
      input.data,
    );
    return reply(200, body);
  } catch (error) {
    if (error instanceof AiQuotaError) return quotaReply(reply, error, ANSWERS_KEPT);
    if (error instanceof TrainingCorrectError) {
      if (error.code === 'not_found') {
        return reply(404, errorBody('not_found', 'Entraînement introuvable.'));
      }
      if (error.code === 'training_done') {
        return reply(409, errorBody('bad_request', 'Cet entraînement est déjà terminé.'));
      }
      return reply(
        400,
        errorBody(
          'bad_request',
          'Une photo est introuvable ou illisible : reprends-la en JPEG ou PNG.',
        ),
      );
    }
    if (error instanceof EntryAiError) {
      return reply(
        502,
        errorBody('ai_error', `L’IA a répondu de travers. Réessaie. ${ANSWERS_KEPT}`),
      );
    }
    if (error instanceof StoreError) {
      console.error('Correction failed', error.code, error.message);
      return reply(
        500,
        errorBody(
          'server_error',
          `La correction n’a pas pu se faire. Réessaie plus tard. ${ANSWERS_KEPT}`,
        ),
      );
    }
    console.error('Correction call failed', error instanceof Error ? error.message : error);
    return aiFailureReply(reply, error, `Réessaie plus tard. ${ANSWERS_KEPT}`);
  }
}

const TOO_LARGE = errorBody('too_large', 'Ce morceau de son est trop gros.');
const MIME_TYPES: ReadonlySet<string> = new Set(TRANSCRIBE_MIME_TYPES);

/**
 * A chunk of a recorded course to transcribe (step 4 lot 4): its sound in the body (WAV), where it
 * starts in the recording, how long it lasts and the topic of the course in the query. Nothing is
 * stored.
 */
async function transcribe({
  request,
  config,
  deps,
  store,
  reply,
}: RouteContext): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const startS = Number(query.get('start'));
  const durationS = Number(query.get('duration'));
  const language = query.get('language');
  const topic = query.get('topic')?.replace(/\s+/g, ' ').trim() || null;
  const mimeType = (request.headers.get('Content-Type') ?? '').split(';')[0]?.trim().toLowerCase();
  if (
    !query.has('start') ||
    !Number.isFinite(startS) ||
    startS < 0 ||
    startS > 86_400 ||
    !Number.isFinite(durationS) ||
    durationS <= 0 ||
    durationS > TRANSCRIBE_MAX_S ||
    !mimeType ||
    !MIME_TYPES.has(mimeType) ||
    (language !== null && !/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/i.test(language)) ||
    (topic !== null && topic.length > TRANSCRIBE_TOPIC_MAX)
  ) {
    return reply(400, BAD_REQUEST);
  }
  if (Number(request.headers.get('Content-Length') ?? 0) > TRANSCRIBE_MAX_BYTES) {
    return reply(413, TOO_LARGE);
  }
  const audio = await request.arrayBuffer();
  if (audio.byteLength === 0) return reply(400, BAD_REQUEST);
  if (audio.byteLength > TRANSCRIBE_MAX_BYTES) return reply(413, TOO_LARGE);

  try {
    const body = await transcribeChunk(
      { ai: deps.createAi(config), store, model: config.GEMINI_MODEL },
      { audio, mimeType, startS, durationS, language, topic },
    );
    return reply(200, body);
  } catch (error) {
    return transcribeFailure(reply, error);
  }
}

function transcribeFailure(reply: Reply, error: unknown): Response {
  if (error instanceof AiQuotaError) return quotaReply(reply, error, '');
  if (error instanceof TranscribeError) {
    if (error.code === 'bad_answer') {
      return reply(502, errorBody('ai_error', 'L’IA a répondu de travers. Réessaie.'));
    }
    return reply(500, errorBody('server_error', 'La transcription n’est pas disponible.'));
  }
  console.error('Transcribe call failed', error instanceof Error ? error.message : error);
  return aiFailureReply(reply, error, 'Réessaie plus tard.');
}

const EXACT_QUOTA = 'Les modèles les plus précis ont atteint leur quota du jour (retour vers 9 h).';

/** How long a model that tells the times right may take for a stretch: 25 s to 3 minutes, measured. */
const EXACT_VIDEO_MS = 240_000;

/**
 * The models that watch a video, in the order they are asked: those that tell the times right, each
 * once, then the app's, which always has calls left.
 */
function videoWatchers(config: ApiConfig, deps: Deps): VideoWatcher[] {
  const own = config.GEMINI_MODEL;
  return [
    ...EXACT_VIDEO_MODELS.filter((model) => model !== own).map((model) => ({
      ai: deps.createAi(config, { model, timeoutMs: EXACT_VIDEO_MS, retryDelays: [] }),
      model,
      exact: true,
    })),
    { ai: deps.createAi(config), model: own, exact: EXACT_VIDEO_MODELS.includes(own) },
  ];
}

/**
 * A stretch of a public YouTube video to transcribe (lot added to step 4): the AI watches it from
 * its link, which takes up to a few minutes. Nothing is stored: the app saves the segments.
 */
async function transcribeYoutube({
  request,
  cors,
  config,
  deps,
  store,
  reply,
}: RouteContext): Promise<Response> {
  const input = transcribeVideoRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply(400, BAD_REQUEST);
  const { video_id, start_s, end_s, language, topic, exact_only } = input.data;
  const answer = transcribeVideo(
    {
      store,
      watchers: videoWatchers(config, deps).filter((watcher) => watcher.exact || !exact_only),
    },
    { videoId: video_id, startS: start_s, endS: end_s, language, topic: topic || null },
  ).then(
    (body) => reply(200, body),
    (error: unknown) =>
      // The other model still has calls: only these are out of theirs.
      exact_only && error instanceof AiQuotaError && error.period !== 'minute'
        ? reply(429, errorBody('ai_quota', EXACT_QUOTA))
        : transcribeFailure(reply, error),
  );
  return whenReady(answer, cors ?? undefined);
}

/** YouTube videos, read before their transcript (lot added to step 4): nothing is stored here. */
async function youtubeVideos({ request, config, deps, reply }: RouteContext): Promise<Response> {
  const input = youtubeVideosRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply(400, BAD_REQUEST);
  if (!config.YOUTUBE_API_KEY) {
    return reply(
      503,
      errorBody(
        'youtube_unavailable',
        'La lecture des vidéos YouTube n’est pas encore configurée.',
      ),
    );
  }
  try {
    const videos = await deps.readVideos([...new Set(input.data.ids)], config.YOUTUBE_API_KEY);
    return reply(200, { videos });
  } catch (error) {
    return youtubeFailure(reply, error, 'YouTube videos failed');
  }
}

function youtubeFailure(reply: Reply, error: unknown, what: string): Response {
  if (error instanceof YoutubeError && error.code === 'quota') {
    return reply(
      429,
      errorBody('youtube_quota', 'Le quota du jour de YouTube est atteint. Réessaie demain.'),
    );
  }
  console.error(what, error instanceof Error ? error.message : error);
  return reply(
    502,
    errorBody('youtube_unavailable', 'YouTube ne répond pas pour l’instant. Réessaie plus tard.'),
  );
}

const NO_GITHUB = 'La lecture des repos privés n’est pas encore configurée.';
const GITHUB_DOWN = 'GitHub ne répond pas pour l’instant. Réessaie dans un moment.';

/**
 * The user's GitHub token (step 10): GitHub says whose it is and until when, then the Worker keeps
 * it encrypted, in place of the one before. The token itself never comes back.
 */
async function githubToken({
  request,
  config,
  deps,
  user,
  store,
  reply,
}: RouteContext): Promise<Response> {
  const input = githubTokenRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    return reply(
      400,
      errorBody('github_token_rejected', 'Ce n’est pas un jeton GitHub : copie-le en entier.'),
    );
  }
  const key = config.REPO_TOKEN_KEY;
  if (!key) return reply(503, errorBody('github_unavailable', NO_GITHUB));
  const check = await checkGithubToken(input.data.token, {
    fetch: deps.github,
    userAgent: GITHUB_USER_AGENT,
  });
  if (!check.ok) {
    return check.reason === 'token_rejected'
      ? reply(
          400,
          errorBody(
            'github_token_rejected',
            'GitHub ne reconnaît pas ce jeton : copie-le en entier, ou crée-en un autre.',
          ),
        )
      : reply(502, errorBody('github_unavailable', GITHUB_DOWN));
  }
  try {
    await store.saveGithubAccount({
      login: check.account.login,
      token_cipher: await encryptToken(input.data.token, key, user.id),
      expires_at: check.account.expires_at,
    });
  } catch (error) {
    if (error instanceof TokenKeyError) {
      console.error('GitHub token key', error.message);
      return reply(503, errorBody('github_unavailable', NO_GITHUB));
    }
    console.error('GitHub token not kept', error instanceof Error ? error.message : error);
    return reply(500, errorBody('server_error', 'Le jeton n’a pas pu être gardé. Réessaie.'));
  }
  return reply(200, check.account);
}

/** A repo read with the user's token (step 10): private repos too. Nothing is stored here. */
async function githubRepo({
  request,
  config,
  deps,
  user,
  store,
  reply,
}: RouteContext): Promise<Response> {
  const input = githubRepoRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply(400, BAD_REQUEST);
  const rejected = errorBody(
    'github_token_rejected',
    'GitHub n’accepte plus le jeton de DamdiPedia (expiré ou supprimé) : remplace-le dans Réglages.',
  );
  const token = await githubTokenOf(store, config, user.id);
  if (!token) return reply(409, rejected);
  const read = await readGithubRepo(input.data.ref, {
    fetch: deps.github,
    token,
    userAgent: GITHUB_USER_AGENT,
  });
  if (read.ok) return reply(200, read.preview);
  if (read.reason === 'token_rejected') return reply(409, rejected);
  if (read.reason === 'limited') {
    return reply(
      429,
      errorBody('rate_limited', 'GitHub limite les appels pour l’instant. Réessaie plus tard.'),
    );
  }
  console.error('GitHub repo failed', read.detail ?? read.reason);
  return reply(502, errorBody('github_unavailable', GITHUB_DOWN));
}

/** Entries close in meaning given to the search screen, at most. */
const MEANING_LIMIT = 8;

/**
 * The entries close in meaning to what is searched (step 11), for the search screen, under its
 * results by words. Without Gemini (quota, failure), none: the screen keeps its results by words.
 */
async function searchMeaning({ request, config, deps, store, reply }: RouteContext) {
  const input = meaningSearchRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply(400, BAD_REQUEST);
  const results = await searchByMeaning({ ai: deps.createAi(config), store }, input.data.query, {
    spaceId: input.data.space_id ?? null,
    typeId: input.data.type_id ?? null,
    limit: input.data.limit ?? MEANING_LIMIT,
  });
  const body: MeaningSearchResponse = { results };
  return reply(200, body);
}

/** A YouTube playlist, read for its import (step 4 lot 3): nothing is stored here. */
async function youtubePlaylist({ request, config, deps, reply }: RouteContext): Promise<Response> {
  const input = youtubePlaylistRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply(400, BAD_REQUEST);
  const id = youtubePlaylistId(input.data.url);
  if (!id) {
    return reply(400, errorBody('bad_request', 'Ce n’est pas l’adresse d’une playlist YouTube.'));
  }
  if (!config.YOUTUBE_API_KEY) {
    return reply(
      503,
      errorBody('youtube_unavailable', 'L’import de playlists n’est pas encore configuré.'),
    );
  }
  try {
    const playlist = await deps.readPlaylist(id, config.YOUTUBE_API_KEY);
    if (!playlist) {
      return reply(
        404,
        errorBody('not_found', 'Playlist introuvable : elle est peut-être privée.'),
      );
    }
    return reply(200, playlist);
  } catch (error) {
    return youtubeFailure(reply, error, 'YouTube playlist failed');
  }
}

/** What the Memory says when it fails, as the last event of its answer. */
function memoryFailure(error: unknown): Failure {
  if (error instanceof AiQuotaError) return quotaFailure(error, '');
  if (error instanceof MemoryError && error.code === 'not_found') {
    return { status: 404, code: 'not_found', message: 'Cette fiche ou cet espace n’existe plus.' };
  }
  if (error instanceof MemoryError && error.code === 'bad_answer') {
    return { status: 502, code: 'ai_error', message: 'L’IA a répondu de travers. Réessaie.' };
  }
  if (error instanceof MemoryError || error instanceof StoreError) {
    console.error('Memory failed', error.code, error.message);
    return {
      status: 500,
      code: 'server_error',
      message: 'La recherche a échoué. Réessaie plus tard.',
    };
  }
  console.error('Memory call failed', error instanceof Error ? error.message : error);
  return aiFailure(error, 'Réessaie plus tard.');
}

/**
 * The Memory (spec 6.3 and 8.6): a question on the base, answered with its sources. The answer
 * is a stream of JSON lines (NDJSON): the steps as they come, the sources, then the answer, or an
 * error. Once the stream has started, a failure is its last line.
 */
async function memoryAsk({
  request,
  cors,
  config,
  deps,
  user,
  store,
  reply,
}: RouteContext): Promise<Response> {
  const input = memoryAskRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply(400, BAD_REQUEST);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: MemoryEvent) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        return Promise.resolve();
      };
      try {
        await askMemory(
          {
            ai: deps.createAi(config),
            store,
            model: config.GEMINI_MODEL,
            repos: readerFor(deps.repos, store, config, user.id),
          },
          input.data,
          send,
        );
      } catch (error) {
        const failure = memoryFailure(error);
        await send({ type: 'error', code: failure.code, message: failure.message });
      } finally {
        controller.close();
      }
    },
  });
  const headers = new Headers({
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  if (cors) Object.entries(cors).forEach(([key, value]) => headers.set(key, value));
  return new Response(stream, { status: 200, headers });
}
