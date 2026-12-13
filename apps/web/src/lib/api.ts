import {
  aiTestResponseSchema,
  API_ROUTES,
  apiErrorBodySchema,
  type AiTestResponse,
  type WebEnv,
} from '@damdipedia/shared';
import { apiErrorsText } from '../texts/errors';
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
}

/** Calls the `api` Worker with the user's Supabase access token. */
export function createApiClient(env: WebEnv, supabase: AppSupabaseClient): ApiClient {
  async function post(path: string): Promise<unknown> {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new ApiError('unauthorized', apiErrorsText.signInRequired);

    let response: Response;
    try {
      response = await fetch(`${env.VITE_API_URL}${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      throw new ApiError('network', apiErrorsText.network);
    }

    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const parsed = apiErrorBodySchema.safeParse(body);
      if (parsed.success) throw new ApiError(parsed.data.error.code, parsed.data.error.message);
      throw new ApiError('unknown', apiErrorsText.unexpected(response.status));
    }
    return body;
  }

  return {
    async aiTest() {
      return aiTestResponseSchema.parse(await post(API_ROUTES.aiTest));
    },
  };
}
