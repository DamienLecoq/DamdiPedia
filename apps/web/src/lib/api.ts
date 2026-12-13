import {
  aiTestResponseSchema,
  API_ROUTES,
  apiErrorBodySchema,
  librarianFileResponseSchema,
  setupProposalSchema,
  setupQuestionsResponseSchema,
  type AiTestResponse,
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
}

/** Calls the `api` Worker with the user's Supabase access token. */
export function createApiClient(env: WebEnv, supabase: AppSupabaseClient): ApiClient {
  async function post(path: string, body?: unknown): Promise<unknown> {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new ApiError('unauthorized', apiErrorsText.signInRequired);

    let response: Response;
    try {
      response = await fetch(`${env.VITE_API_URL}${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new ApiError('network', apiErrorsText.network);
    }

    const answer: unknown = await response.json().catch(() => null);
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
  };
}
