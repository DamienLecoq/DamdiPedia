import type { AiProvider } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { AiProviderError, AiQuotaError } from '../src/ai/errors';
import { handleRequest, type Deps } from '../src/app';
import type { Env } from '../src/env';
import { StoreError } from '../src/librarian/store';
import { a1Answer, fakeStore, IDS, NOW, sequentialIds } from './fixtures';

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

function makeDeps(
  ai?: Partial<AiProvider>,
  store = fakeStore(),
  userId: string | null = 'user-a',
): Deps & { store: ReturnType<typeof fakeStore> } {
  return {
    store,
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
      generateStructured: () =>
        Promise.resolve({
          data: a1Answer(),
          model: 'gemini-test-001',
          usage: { inputTokens: 900, outputTokens: 300 },
        }),
      ...ai,
    }),
    createStore: vi.fn(() => store),
    newId: sequentialIds(),
  };
}

function aiTestRequest(headers: Record<string, string> = {}): Request {
  return new Request('https://api.example.workers.dev/ai/test', {
    method: 'POST',
    headers: { Origin: APP_ORIGIN, ...headers },
  });
}

function fileRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('https://api.example.workers.dev/librarian/file', {
    method: 'POST',
    headers: {
      Origin: APP_ORIGIN,
      Authorization: 'Bearer valid-token',
      'Content-Type': 'application/json',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const FILE_BODY = { capture_id: IDS.capture, now: NOW, space_hint: null };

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

  it('calls the AI for an authenticated user, rate limited per user, and logs the call', async () => {
    const env = makeEnv();
    const deps = makeDeps();
    const response = await handleRequest(
      aiTestRequest({ Authorization: 'Bearer valid-token' }),
      env,
      deps,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: 'Oui, je te reçois.', model: 'gemini-test-001' });
    expect(env.AI_RATE_LIMITER.limit).toHaveBeenCalledWith({ key: 'user-a' });
    expect(deps.createStore).toHaveBeenCalledWith(expect.anything(), 'valid-token');
    expect(deps.store.logUsage).toHaveBeenCalledWith({
      feature: 'ai_test',
      model: 'gemini-test-001',
      inputTokens: 5,
      outputTokens: 6,
      ok: true,
    });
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
    const deps = makeDeps({ generateText: () => Promise.reject(new AiQuotaError()) });
    const response = await handleRequest(
      aiTestRequest({ Authorization: 'Bearer valid-token' }),
      makeEnv(),
      deps,
    );
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ error: { code: 'ai_quota' } });
    expect(deps.store.logUsage).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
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

describe('POST /librarian/file', () => {
  it('files a capture for the signed-in user', async () => {
    const env = makeEnv();
    const deps = makeDeps();
    const response = await handleRequest(fileRequest(FILE_BODY), env, deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      session_id: IDS.session,
      space_id: IDS.guitare,
      proposals: 4,
    });
    expect(env.AI_RATE_LIMITER.limit).toHaveBeenCalledWith({ key: 'user-a' });
    expect(deps.store.fileWithAi).toHaveBeenCalledTimes(1);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN);
  });

  it('requires a token and a POST', async () => {
    const deps = makeDeps();
    const anonymous = await handleRequest(
      fileRequest(FILE_BODY, { Authorization: '' }),
      makeEnv(),
      deps,
    );
    expect(anonymous.status).toBe(401);
    const get = await handleRequest(
      new Request('https://api.example.workers.dev/librarian/file', {
        headers: { Origin: APP_ORIGIN, Authorization: 'Bearer valid-token' },
      }),
      makeEnv(),
      deps,
    );
    expect(get.status).toBe(405);
    expect(deps.store.getCapture).not.toHaveBeenCalled();
  });

  it('refuses a malformed request', async () => {
    for (const body of [
      'not json',
      { capture_id: 'nope', now: NOW },
      { capture_id: IDS.capture },
    ]) {
      const response = await handleRequest(fileRequest(body), makeEnv(), makeDeps());
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: 'bad_request' } });
    }
  });

  it('explains a capture that is missing, already filed or changed', async () => {
    const missing = await handleRequest(
      fileRequest(FILE_BODY),
      makeEnv(),
      makeDeps(undefined, fakeStore({ capture: null })),
    );
    expect(missing.status).toBe(404);

    const filed = await handleRequest(
      fileRequest(FILE_BODY),
      makeEnv(),
      makeDeps(
        undefined,
        fakeStore({ capture: { id: IDS.capture, raw_text: 'x', status: 'done' } }),
      ),
    );
    expect(filed.status).toBe(409);
    expect(await filed.json()).toMatchObject({ error: { code: 'capture_filed' } });

    const store = fakeStore();
    store.fileWithAi.mockRejectedValue(new StoreError('capture_changed'));
    const changed = await handleRequest(
      fileRequest(FILE_BODY),
      makeEnv(),
      makeDeps(undefined, store),
    );
    expect(changed.status).toBe(409);
    expect(await changed.json()).toMatchObject({ error: { code: 'capture_changed' } });
  });

  it('asks for a space first', async () => {
    const response = await handleRequest(
      fileRequest(FILE_BODY),
      makeEnv(),
      makeDeps(undefined, fakeStore({ spaces: [] })),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: 'needs_a_space' } });
  });

  it('keeps the capture waiting when the quota is used up', async () => {
    const deps = makeDeps({ generateStructured: () => Promise.reject(new AiQuotaError()) });
    const response = await handleRequest(fileRequest(FILE_BODY), makeEnv(), deps);
    expect(response.status).toBe(429);
    const body = await response.json<{ error: { code: string; message: string } }>();
    expect(body.error.code).toBe('ai_quota');
    expect(body.error.message).toContain('À ranger');
    expect(deps.store.fileWithAi).not.toHaveBeenCalled();
  });

  it('hides failures behind messages that keep the capture waiting', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const provider = await handleRequest(
      fileRequest(FILE_BODY),
      makeEnv(),
      makeDeps({
        generateStructured: () => Promise.reject(new AiProviderError('Gemini a répondu 500', 500)),
      }),
    );
    expect(provider.status).toBe(502);
    expect(await provider.json()).toMatchObject({ error: { code: 'ai_error' } });

    const wrongShape = await handleRequest(
      fileRequest(FILE_BODY),
      makeEnv(),
      makeDeps({
        generateStructured: () =>
          Promise.resolve({ data: {}, model: 'm', usage: { inputTokens: 1, outputTokens: 1 } }),
      }),
    );
    expect(wrongShape.status).toBe(502);

    const store = fakeStore();
    store.fileWithAi.mockRejectedValue(new StoreError('unknown', 'connection reset'));
    const broken = await handleRequest(
      fileRequest(FILE_BODY),
      makeEnv(),
      makeDeps(undefined, store),
    );
    expect(broken.status).toBe(500);
    const body = await broken.json<{ error: { code: string; message: string } }>();
    expect(body.error.code).toBe('server_error');
    expect(body.error.message).not.toContain('connection reset');
  });
});
