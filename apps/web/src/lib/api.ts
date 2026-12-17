import {
  aiTestResponseSchema,
  API_ROUTES,
  apiErrorBodySchema,
  coachPathResponseSchema,
  entryAiResponseSchema,
  librarianFileResponseSchema,
  setupProposalSchema,
  setupQuestionsResponseSchema,
  type AiTestResponse,
  type CoachPathRequest,
  type CoachPathResponse,
  type EntryAiRequest,
  type EntryAiResponse,
  type LibrarianFileRequest,
  type LibrarianFileResponse,
  type SetupProposal,
  type SetupProposalRequest,
  type SetupQuestionsRequest,
  type SetupQuestionsResponse,
  type WebEnv,
} from '@damdipedia/shared';
import { apiErrorsText } from '../texts/errors';
import { localMoment } from './dates';
import type { AppSupabaseClient } from './supabase';

export class ApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

export interface ApiClient {
  aiTest(): Promise<AiTestResponse>;
  /**
   * Files a saved capture with the AI (spec 6.1): the Worker creates the session and stores the
   * proposals to review. `spaceHint`: the space used last time, if the text does not say.
   */
  fileWithAi(captureId: string, spaceHint: string | null): Promise<LibrarianFileResponse>;
  /** Guided space creation (spec 6.2): the questions about a new space. */
  setupQuestions(request: SetupQuestionsRequest): Promise<SetupQuestionsResponse>;
  /** Guided space creation: the types proposed from the answers. Nothing is created. */
  setupProposal(request: SetupProposalRequest): Promise<SetupProposal>;
  /**
   * Étoffer (spec 6.5): the AI proposes values for the empty fields and links, from the base only.
   * What the settings let it do alone is applied at once; the rest waits for the review.
   */
  enrichEntry(entryId: string): Promise<EntryAiResponse>;
  /** Rewrites the content of an entry cleanly (spec 6.5), the original kept beside it. */
  rewriteEntry(entryId: string): Promise<EntryAiResponse>;
  /** The Coach's path for a skill (spec 6.4, mode base_general). Nothing is stored. */
  coachPath(skillId: string): Promise<CoachPathResponse>;
}

/**
 * How long the screen waits for the Worker. The Worker gives up on the AI before that (90 s a
 * call): this only guards against a Worker that never answers, so the screen never spins forever.
 */
const TIMEOUT_MS = 180_000;

/** Calls the `api` Worker with the user's Supabase access token. */
export function createApiClient(env: WebEnv, supabase: AppSupabaseClient): ApiClient {
  async function post(path: string, body?: unknown): Promise<unknown> {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new ApiError('unauthorized', apiErrorsText.signInRequired);

    const signal = AbortSignal.timeout(TIMEOUT_MS);
    let response: Response;
    let answer: unknown;
    try {
      response = await fetch(`${env.VITE_API_URL}${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal,
      });
      answer = await response.json().catch(() => {
        if (signal.aborted) throw signal.reason;
        return null;
      });
    } catch {
      if (signal.aborted) throw new ApiError('ai_busy', apiErrorsText.timeout);
      throw new ApiError('network', apiErrorsText.network);
    }

    if (!response.ok) {
      const parsed = apiErrorBodySchema.safeParse(answer);
      if (parsed.success) throw new ApiError(parsed.data.error.code, parsed.data.error.message);
      throw new ApiError('unknown', apiErrorsText.unexpected(response.status));
    }
    return answer;
  }

  return {
    async aiTest() {
      return aiTestResponseSchema.parse(await post(API_ROUTES.aiTest));
    },

    async fileWithAi(captureId, spaceHint) {
      const request: LibrarianFileRequest = {
        capture_id: captureId,
        now: localMoment(),
        space_hint: spaceHint,
      };
      return librarianFileResponseSchema.parse(await post(API_ROUTES.librarianFile, request));
    },

    async setupQuestions(request) {
      return setupQuestionsResponseSchema.parse(await post(API_ROUTES.setupQuestions, request));
    },

    async setupProposal(request) {
      return setupProposalSchema.parse(await post(API_ROUTES.setupProposal, request));
    },

    async enrichEntry(entryId) {
      const request: EntryAiRequest = { entry_id: entryId, now: localMoment() };
      return entryAiResponseSchema.parse(await post(API_ROUTES.enrichEntry, request));
    },

    async rewriteEntry(entryId) {
      const request: EntryAiRequest = { entry_id: entryId, now: localMoment() };
      return entryAiResponseSchema.parse(await post(API_ROUTES.rewriteEntry, request));
    },

    async coachPath(skillId) {
      const request: CoachPathRequest = { skill_id: skillId, now: localMoment() };
      return coachPathResponseSchema.parse(await post(API_ROUTES.coachPath, request));
    },
  };
}
