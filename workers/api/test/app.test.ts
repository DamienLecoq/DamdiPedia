import type { AiProvider } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { AiProviderError, AiQuotaError } from '../src/ai/errors';
import { handleRequest, type Deps } from '../src/app';
import type { Env } from '../src/env';

const APP_ORIGIN = 'https://damdipedia-web.example.workers.dev';
const GEMINI_KEY = 'gemini-secret-key-value';

function makeEnv(overrides: Partial<Env> = {}, allowed = true): Env {
  return {
    SUPABASE_URL: 'https://abcd.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
    ALLOWED_ORIGINS: `${APP_ORIGIN},http://localhost:5173`,
    GEMINI_MODEL: 'gemini-test',
    GEMINI_API_KEY: GEMINI_KEY,
    AI_RATE_LIMITER: { limit: vi.fn(() => Promise.resolve({ success: allowed })) },
    ...overrides,
  };
}

function makeDeps(ai?: Partial<AiProvider>, userId: string | null = 'user-a'): Deps {
  return {
    verifyToken: vi.fn((token: string) =>
      Promise.resolve(token === 'valid-token' && userId ? { id: userId } : null),
    ),
    createAi: () => ({
      generateText: () =>
        Promise.resolve({
          text: 'Oui, je te reçois.',
          model: 'gemini-test-001',
          usage: { inputTokens: 5, outputTokens: 6 },
        }),
      ...ai,
    }),
  };
}

function aiTestRequest(headers: Record<string, string> = {}): Request {
  return new Request('https://api.example.workers.dev/ai/test', {
    method: 'POST',
    headers: { Origin: APP_ORIGIN, ...headers },
  });
}

describe('handleRequest', () => {
  it('reports missing configuration by name, without values', async () => {
    const response = await handleRequest(
      aiTestRequest(),
      makeEnv({ GEMINI_MODEL: undefined, SUPABASE_URL: '' }),
      makeDeps(),
    );
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body).toMatchObject({ error: { code: 'config_missing' } });
    const text = JSON.stringify(body);
    expect(text).toContain('GEMINI_MODEL');
    expect(text).toContain('SUPABASE_URL');
    expect(text).not.toContain(GEMINI_KEY);
  });

  it('answers the preflight of an allowed origin', async () => {
    const response = await handleRequest(
      new Request('https://api.example.workers.dev/ai/test', {
        method: 'OPTIONS',
        headers: { Origin: APP_ORIGIN },
      }),
      makeEnv(),
      makeDeps(),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN);
    expect(response.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
  });

  it('refuses an unknown origin', async () => {
    const response = await handleRequest(
      aiTestRequest({ Origin: 'https://evil.example.com', Authorization: 'Bearer valid-token' }),
      makeEnv(),
      makeDeps(),
    );
    expect(response.status).toBe(403);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('requires a token', async () => {
    const response = await handleRequest(aiTestRequest(), makeEnv(), makeDeps());
    expect(response.status).toBe(401);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN);
  });

  it('rejects an invalid token', async () => {
    const response = await handleRequest(
      aiTestRequest({ Authorization: 'Bearer forged-token' }),
      makeEnv(),
      makeDeps(),
    );
    expect(response.status).toBe(401);
  });

  it('calls the AI for an authenticated user, rate limited per user', async () => {
    const env = makeEnv();
    const response = await handleRequest(
      aiTestRequest({ Authorization: 'Bearer valid-token' }),
      env,
      makeDeps(),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: 'Oui, je te reçois.', model: 'gemini-test-001' });
    expect(env.AI_RATE_LIMITER.limit).toHaveBeenCalledWith({ key: 'user-a' });
  });

  it('stops a user over the rate limit', async () => {
    const response = await handleRequest(
      aiTestRequest({ Authorization: 'Bearer valid-token' }),
      makeEnv({}, false),
      makeDeps(),
    );
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ error: { code: 'rate_limited' } });
  });

  it('explains an exhausted AI quota', async () => {
    const response = await handleRequest(
      aiTestRequest({ Authorization: 'Bearer valid-token' }),
      makeEnv(),
      makeDeps({ generateText: () => Promise.reject(new AiQuotaError()) }),
    );
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ error: { code: 'ai_quota' } });
  });

  it('hides provider failures behind a generic message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await handleRequest(
      aiTestRequest({ Authorization: 'Bearer valid-token' }),
      makeEnv(),
      makeDeps({
        generateText: () => Promise.reject(new AiProviderError('Gemini a répondu 500', 500)),
      }),
    );
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: { code: 'ai_error' } });
  });

  it('answers the health check', async () => {
    const response = await handleRequest(
      new Request('https://api.example.workers.dev/health'),
      makeEnv(),
      makeDeps(),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it('returns 404 for an unknown route', async () => {
    const response = await handleRequest(
      new Request('https://api.example.workers.dev/nope'),
      makeEnv(),
      makeDeps(),
    );
    expect(response.status).toBe(404);
  });
});
