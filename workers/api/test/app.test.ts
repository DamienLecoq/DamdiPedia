import type { AiProvider } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { AiProviderError, AiQuotaError } from '../src/ai/errors';
import { handleRequest, type Deps } from '../src/app';
import type { Env } from '../src/env';
import { StoreError, type TrainingToCorrect } from '../src/librarian/store';
import { YoutubeError } from '../src/youtube/playlist';
import {
  fakeRepos,
  a1Answer,
  CHORDS_ENTRY,
  CHORDS_ITEMS,
  CHORDS_SESSION,
  KATAKANA_HIT,
  fakeStore,
  IDS,
  NOW,
  sequentialIds,
  setupProposalAnswer,
  setupQuestionsAnswer,
  WONDERWALL_ENTRY,
  WONDERWALL_SESSION,
} from './fixtures';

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
    MCP_RATE_LIMITER: { limit: vi.fn(() => Promise.resolve({ success: allowed })) },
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
    verifyMcpToken: vi.fn((token: string) =>
      Promise.resolve(token === 'claude-token' && userId ? { id: userId } : null),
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
    repos: fakeRepos(),
    github: vi.fn(() => Promise.resolve(new Response(null, { status: 404 }))),
    readPlaylist: vi.fn(() => Promise.resolve(null)),
    readVideos: vi.fn(() => Promise.resolve([])),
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

function setupRequest(
  path: 'questions' | 'proposal',
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(`https://api.example.workers.dev/space-setup/${path}`, {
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

const BASICS = { name: 'Guitare', description: 'Je joue depuis deux ans.' };
const PROPOSAL_BODY = {
  ...BASICS,
  answers: [
    { question: 'Que veux-tu suivre ?', answer: 'Des exercices' },
    { question: 'Comment notes-tu tes progrès ?', answer: null },
  ],
};

function answering(data: unknown): Partial<AiProvider> {
  return {
    generateStructured: () =>
      Promise.resolve({
        data,
        model: 'gemini-test-001',
        usage: { inputTokens: 400, outputTokens: 90 },
      }),
  };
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
    // Without a bucket in this environment: the store reads the photos from Supabase Storage.
    expect(deps.createStore).toHaveBeenCalledWith(expect.anything(), 'valid-token', undefined);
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

  it('asks to wait a minute when only the quota of the minute is spent', async () => {
    const deps = makeDeps({ generateText: () => Promise.reject(new AiQuotaError('minute')) });
    const response = await handleRequest(
      aiTestRequest({ Authorization: 'Bearer valid-token' }),
      makeEnv(),
      deps,
    );
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      error: { code: 'rate_limited', message: expect.stringContaining('une minute') as unknown },
    });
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
        generateText: () => Promise.reject(new AiProviderError('Gemini a répondu 400', 400)),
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
      pending: 4,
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
        generateStructured: () => Promise.reject(new AiProviderError('Gemini a répondu 400', 400)),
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

describe('POST /space-setup/*', () => {
  it('asks the questions for a new space', async () => {
    const env = makeEnv();
    const deps = makeDeps(answering(setupQuestionsAnswer()));
    const response = await handleRequest(setupRequest('questions', BASICS), env, deps);
    expect(response.status).toBe(200);
    const body = await response.json<{ questions: { text: string; examples: string[] }[] }>();
    expect(body.questions).toHaveLength(3);
    expect(body.questions[0]?.text).toBe('Que veux-tu suivre dans cet espace ?');
    expect(env.AI_RATE_LIMITER.limit).toHaveBeenCalledWith({ key: 'user-a' });
    expect(deps.store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'space_questions', ok: true }),
    );
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN);
  });

  it('proposes types, and turns the refs back into ids', async () => {
    const deps = makeDeps(answering(setupProposalAnswer()));
    const response = await handleRequest(setupRequest('proposal', PROPOSAL_BODY), makeEnv(), deps);
    expect(response.status).toBe(200);
    const body = await response.json<{
      types: { name: string; icon: string | null; fields: { label: string }[] }[];
      reuse: { type_id: string; reason: string }[];
    }>();
    expect(body.types.map((type) => type.name)).toEqual(['Exercice']);
    expect(body.types[0]?.icon).toBe('dumbbell');
    expect(body.types[0]?.fields.map((field) => field.label)).toEqual(['Statut', 'Tempo', 'Vidéo']);
    expect(body.reuse).toEqual([
      { type_id: IDS.morceau, reason: 'Tes morceaux ont déjà leur type.' },
    ]);
    expect(deps.store.listTypes).toHaveBeenCalledTimes(1);
    expect(deps.store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'space_proposal', ok: true }),
    );
  });

  it('requires a token, a POST and the rate limit', async () => {
    const deps = makeDeps();
    for (const path of ['questions', 'proposal'] as const) {
      const anonymous = await handleRequest(
        setupRequest(path, PROPOSAL_BODY, { Authorization: '' }),
        makeEnv(),
        deps,
      );
      expect(anonymous.status).toBe(401);
      const get = await handleRequest(
        new Request(`https://api.example.workers.dev/space-setup/${path}`, {
          headers: { Origin: APP_ORIGIN, Authorization: 'Bearer valid-token' },
        }),
        makeEnv(),
        deps,
      );
      expect(get.status).toBe(405);
      const limited = await handleRequest(
        setupRequest(path, PROPOSAL_BODY),
        makeEnv({}, false),
        deps,
      );
      expect(limited.status).toBe(429);
    }
    expect(deps.store.logUsage).not.toHaveBeenCalled();
  });

  it('refuses a malformed request', async () => {
    const tooMany = Array.from({ length: 7 }, () => ({ question: 'Q ?', answer: null }));
    const cases: ['questions' | 'proposal', unknown][] = [
      ['questions', 'not json'],
      ['questions', { name: '   ' }],
      ['questions', { name: 'x'.repeat(81) }],
      ['proposal', { ...BASICS }],
      ['proposal', { ...BASICS, answers: tooMany }],
      ['proposal', { ...BASICS, answers: [{ question: '', answer: 'a' }] }],
    ];
    for (const [path, body] of cases) {
      const response = await handleRequest(setupRequest(path, body), makeEnv(), makeDeps());
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: 'bad_request' } });
    }
  });

  it('offers to start empty when the quota is used up', async () => {
    const deps = makeDeps({ generateStructured: () => Promise.reject(new AiQuotaError()) });
    const response = await handleRequest(setupRequest('questions', BASICS), makeEnv(), deps);
    expect(response.status).toBe(429);
    const body = await response.json<{ error: { code: string; message: string } }>();
    expect(body.error.code).toBe('ai_quota');
    expect(body.error.message).toContain('Commence vide');
  });

  it('offers to retry soon when only the quota of the minute is spent', async () => {
    const deps = makeDeps({
      generateStructured: () => Promise.reject(new AiQuotaError('minute')),
    });
    const response = await handleRequest(setupRequest('questions', BASICS), makeEnv(), deps);
    expect(response.status).toBe(429);
    const body = await response.json<{ error: { code: string; message: string } }>();
    expect(body.error.code).toBe('rate_limited');
    expect(body.error.message).toContain('une minute');
  });

  it('tells a busy or slow AI from a refused call', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const status of [500, 503, 504]) {
      const response = await handleRequest(
        setupRequest('proposal', { ...BASICS, answers: [] }),
        makeEnv(),
        makeDeps({
          generateStructured: () =>
            Promise.reject(new AiProviderError('Gemini n’a pas répondu à temps', status)),
        }),
      );
      expect(response.status).toBe(503);
      const body = await response.json<{ error: { code: string; message: string } }>();
      expect(body.error.code).toBe('ai_busy');
      expect(body.error.message).toContain('surchargée ou trop lente');
    }
  });

  it('hides failures behind messages that offer to retry or start empty', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const wrongShape = await handleRequest(
      setupRequest('proposal', PROPOSAL_BODY),
      makeEnv(),
      makeDeps(answering({ types: 'Exercice' })),
    );
    expect(wrongShape.status).toBe(502);
    expect(await wrongShape.json()).toMatchObject({
      error: {
        code: 'ai_error',
        message: 'L’IA a répondu de travers. Réessaie, ou commence vide.',
      },
    });

    const provider = await handleRequest(
      setupRequest('questions', BASICS),
      makeEnv(),
      makeDeps({
        generateStructured: () => Promise.reject(new AiProviderError('Gemini a répondu 400', 400)),
      }),
    );
    expect(provider.status).toBe(502);
    const body = await provider.json<{ error: { code: string; message: string } }>();
    expect(body.error.code).toBe('ai_error');
    expect(body.error.message).not.toContain('400');

    const store = fakeStore();
    store.listTypes.mockRejectedValue(new StoreError('unknown', 'connection reset'));
    const broken = await handleRequest(
      setupRequest('proposal', PROPOSAL_BODY),
      makeEnv(),
      makeDeps(answering(setupProposalAnswer()), store),
    );
    expect(broken.status).toBe(500);
    expect(await broken.text()).not.toContain('connection reset');
  });
});

describe('POST /entry/*', () => {
  const ENTRY_BODY = { entry_id: IDS.wonderwall, now: NOW };

  function entryRequest(
    path: 'enrich' | 'rewrite',
    body: unknown,
    headers: Record<string, string> = {},
  ) {
    return new Request(`https://api.example.workers.dev/entry/${path}`, {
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

  const entryStore = () =>
    fakeStore({
      entry: WONDERWALL_ENTRY,
      links: [WONDERWALL_SESSION],
    });

  it('enriches an entry for the signed-in user', async () => {
    const deps = makeDeps(
      {
        generateStructured: () =>
          Promise.resolve({
            data: {
              fields: [{ key: 'capo', value: '2', quote: 'capo 2', reason: 'Tes notes' }],
              links: [],
            },
            model: 'gemini-test-001',
            usage: { inputTokens: 10, outputTokens: 5 },
          }),
      },
      entryStore(),
    );
    const response = await handleRequest(entryRequest('enrich', ENTRY_BODY), makeEnv(), deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ids: ['00000000-0000-4000-8000-000000000001'],
      applied: 0,
      pending: 1,
    });
  });

  it('rewrites an entry, or says it is already clean', async () => {
    const deps = makeDeps(
      {
        generateStructured: () =>
          Promise.resolve({
            data: { already_clean: true, blocks: [] },
            model: 'gemini-test-001',
            usage: { inputTokens: 10, outputTokens: 5 },
          }),
      },
      entryStore(),
    );
    const response = await handleRequest(entryRequest('rewrite', ENTRY_BODY), makeEnv(), deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ already_clean: true, pending: 0 });
  });

  it('requires a token, a POST and a valid request', async () => {
    const deps = makeDeps(undefined, entryStore());
    const anonymous = await handleRequest(
      entryRequest('enrich', ENTRY_BODY, { Authorization: '' }),
      makeEnv(),
      deps,
    );
    expect(anonymous.status).toBe(401);
    for (const body of ['nope', { entry_id: 'x', now: NOW }, { entry_id: IDS.wonderwall }]) {
      const response = await handleRequest(entryRequest('rewrite', body), makeEnv(), deps);
      expect(response.status).toBe(400);
    }
    expect(deps.store.getEntry).not.toHaveBeenCalled();
  });

  it('explains an entry that is missing or cannot be rewritten', async () => {
    const missing = await handleRequest(
      entryRequest('enrich', ENTRY_BODY),
      makeEnv(),
      makeDeps(undefined, fakeStore()),
    );
    expect(missing.status).toBe(404);
    const rich = await handleRequest(
      entryRequest('rewrite', ENTRY_BODY),
      makeEnv(),
      makeDeps(
        undefined,
        fakeStore({
          entry: {
            ...WONDERWALL_ENTRY,
            content: { type: 'doc', content: [{ type: 'codeBlock' }] },
          },
        }),
      ),
    );
    expect(rich.status).toBe(409);
    expect(await rich.json()).toMatchObject({ error: { code: 'not_rewritable' } });
  });

  it('says the entry did not change when the AI fails', async () => {
    const quota = await handleRequest(
      entryRequest('enrich', ENTRY_BODY),
      makeEnv(),
      makeDeps({ generateStructured: () => Promise.reject(new AiQuotaError()) }, entryStore()),
    );
    expect(quota.status).toBe(429);
    expect(await quota.json()).toMatchObject({
      error: { code: 'ai_quota', message: expect.stringContaining('pas changé') as unknown },
    });
    const wrong = await handleRequest(
      entryRequest('enrich', ENTRY_BODY),
      makeEnv(),
      makeDeps(
        {
          generateStructured: () =>
            Promise.resolve({
              data: { nope: 1 },
              model: 'm',
              usage: { inputTokens: 0, outputTokens: 0 },
            }),
        },
        entryStore(),
      ),
    );
    expect(wrong.status).toBe(502);
    const store = entryStore();
    store.storeEntryProposals.mockRejectedValue(new StoreError('unknown'));
    const failed = await handleRequest(
      entryRequest('rewrite', ENTRY_BODY),
      makeEnv(),
      makeDeps(
        {
          generateStructured: () =>
            Promise.resolve({
              data: { already_clean: true, blocks: [] },
              model: 'm',
              usage: { inputTokens: 0, outputTokens: 0 },
            }),
        },
        store,
      ),
    );
    expect(failed.status).toBe(500);
  });
});

describe('POST /coach/path', () => {
  const BODY = { skill_id: IDS.accords, now: NOW };

  function coachRequest(body: unknown) {
    return new Request('https://api.example.workers.dev/coach/path', {
      method: 'POST',
      headers: {
        Origin: APP_ORIGIN,
        Authorization: 'Bearer valid-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  const coachStore = (entry = CHORDS_ENTRY) =>
    fakeStore({
      entry,
      links: [CHORDS_SESSION],
      skillItems: { [IDS.accords]: CHORDS_ITEMS },
    });

  const path = {
    intro: 'Reste Em7 → G.',
    steps: [{ item: 'i1', label: 'Em7 → G', advice: 'À 70 bpm.', general: true }],
  };

  it('proposes a path for a skill, and stores nothing', async () => {
    const store = coachStore();
    const deps = makeDeps(
      {
        generateStructured: () =>
          Promise.resolve({
            data: path,
            model: 'gemini-test-001',
            usage: { inputTokens: 10, outputTokens: 5 },
          }),
      },
      store,
    );
    const response = await handleRequest(coachRequest(BODY), makeEnv(), deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      intro: 'Reste Em7 → G.',
      steps: [{ item_id: IDS.em7, label: 'Em7 → G', advice: 'À 70 bpm.', general: true }],
    });
    expect(store.fileWithAi).not.toHaveBeenCalled();
    expect(store.storeEntryProposals).not.toHaveBeenCalled();
  });

  it('says what went wrong: not a skill, a bad answer, the quota', async () => {
    const missing = await handleRequest(
      coachRequest(BODY),
      makeEnv(),
      makeDeps({}, coachStore({ ...CHORDS_ENTRY, system_kind: null })),
    );
    expect(missing.status).toBe(404);

    const wrong = await handleRequest(
      coachRequest(BODY),
      makeEnv(),
      makeDeps(
        {
          generateStructured: () =>
            Promise.resolve({
              data: { intro: '', steps: [] },
              model: 'gemini-test-001',
              usage: { inputTokens: 10, outputTokens: 5 },
            }),
        },
        coachStore(),
      ),
    );
    expect(wrong.status).toBe(502);
    expect((await wrong.json<{ error: { message: string } }>()).error.message).toContain(
      'Rien n’a changé',
    );

    const quota = await handleRequest(
      coachRequest(BODY),
      makeEnv(),
      makeDeps({ generateStructured: () => Promise.reject(new AiQuotaError()) }, coachStore()),
    );
    expect(quota.status).toBe(429);

    const bad = await handleRequest(coachRequest({ skill_id: 'x' }), makeEnv(), makeDeps());
    expect(bad.status).toBe(400);
  });
});

describe('POST /memory/ask', () => {
  const BODY = { question: 'Où j’en suis en katakana ?', mode: 'base', now: NOW };

  function memoryRequest(body: unknown) {
    return new Request('https://api.example.workers.dev/memory/ask', {
      method: 'POST',
      headers: {
        Origin: APP_ORIGIN,
        Authorization: 'Bearer valid-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  async function lines(response: Response): Promise<unknown[]> {
    return (await response.text())
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as unknown);
  }

  const searching: AiProvider['chat'] = (input) =>
    Promise.resolve(
      input.contents.length === 1
        ? {
            parts: [{ functionCall: { name: 'search_entries', args: { query: 'katakana' } } }],
            text: '',
            calls: [{ name: 'search_entries', args: { query: 'katakana' } }],
            model: 'gemini-test-001',
            usage: { inputTokens: 10, outputTokens: 5 },
          }
        : {
            parts: [{ text: 'Tu es en cours [[e1]].' }],
            text: 'Tu es en cours [[e1]].',
            calls: [],
            model: 'gemini-test-001',
            usage: { inputTokens: 10, outputTokens: 5 },
          },
    );

  it('streams the steps, the sources and the answer, one JSON per line', async () => {
    const store = fakeStore({ hits: [KATAKANA_HIT] });
    const response = await handleRequest(
      memoryRequest(BODY),
      makeEnv(),
      makeDeps({ chat: searching }, store),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/x-ndjson; charset=utf-8');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN);
    expect(await lines(response)).toEqual([
      { type: 'step', text: 'Je cherche « katakana »…' },
      {
        type: 'source',
        source: {
          ref: 'e1',
          kind: 'entry',
          entry_id: IDS.katakana,
          title: 'Katakana',
          file_id: null,
          page: null,
        },
      },
      { type: 'answer', text: 'Tu es en cours [[e1]].', mode: 'base' },
    ]);
    expect(store.fileWithAi).not.toHaveBeenCalled();
  });

  it('refuses a bad question before streaming', async () => {
    const response = await handleRequest(
      memoryRequest({ ...BODY, question: '   ' }),
      makeEnv(),
      makeDeps({ chat: searching }),
    );
    expect(response.status).toBe(400);
  });

  it('ends the stream with the error: quota, busy, bad answer', async () => {
    const failing = (error: Error) =>
      handleRequest(
        memoryRequest(BODY),
        makeEnv(),
        makeDeps({ chat: () => Promise.reject(error) }),
      ).then(lines);
    expect(await failing(new AiQuotaError('day'))).toEqual([
      { type: 'error', code: 'ai_quota', message: 'Quota IA du jour atteint (retour vers 9 h).' },
    ]);
    expect(await failing(new AiQuotaError('minute'))).toEqual([
      {
        type: 'error',
        code: 'rate_limited',
        message: 'Trop de demandes à l’IA en ce moment. Réessaie dans une minute.',
      },
    ]);
    expect(await failing(new AiProviderError('Gemini 503', 503))).toEqual([
      {
        type: 'error',
        code: 'ai_busy',
        message: 'L’IA est surchargée ou trop lente en ce moment. Réessaie plus tard.',
      },
    ]);
    const empty = await handleRequest(
      memoryRequest(BODY),
      makeEnv(),
      makeDeps({
        chat: () =>
          Promise.resolve({
            parts: [{ text: '[[e9]]' }],
            text: '[[e9]]',
            calls: [],
            model: 'gemini-test-001',
            usage: { inputTokens: 1, outputTokens: 1 },
          }),
      }),
    ).then(lines);
    expect(empty).toEqual([
      { type: 'error', code: 'ai_error', message: 'L’IA a répondu de travers. Réessaie.' },
    ]);
    const store = fakeStore();
    store.listSpaces.mockRejectedValueOnce(new StoreError('unknown', 'down'));
    const down = await handleRequest(
      memoryRequest(BODY),
      makeEnv(),
      makeDeps({ chat: searching }, store),
    ).then(lines);
    expect(down).toEqual([
      {
        type: 'error',
        code: 'server_error',
        message: 'La recherche a échoué. Réessaie plus tard.',
      },
    ]);
  });
});

describe('POST /sources/path', () => {
  const SOURCE = { ...WONDERWALL_ENTRY, fields: {} };
  const BODY = { source_id: SOURCE.id, space_id: IDS.guitare };

  function pathRequest(body: unknown) {
    return new Request('https://api.example.workers.dev/sources/path', {
      method: 'POST',
      headers: {
        Origin: APP_ORIGIN,
        Authorization: 'Bearer valid-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  const pages = {
    [SOURCE.id]: [
      { file_id: IDS.session, file_name: 'tab.pdf', kind: 'pdf', page: 2, text: 'Intro en Em7' },
    ],
  };

  it('proposes a path from the pages of an entry, and stores nothing', async () => {
    const store = fakeStore({ entry: SOURCE, pages });
    const deps = makeDeps(
      {
        generateStructured: () =>
          Promise.resolve({
            data: {
              intro: 'Le morceau en une compétence.',
              chapters: [
                {
                  ref: 'c1',
                  title: 'Le morceau',
                  after: [],
                  skills: [
                    {
                      ref: 'k1',
                      title: 'Wonderwall',
                      after: [],
                      items: [
                        {
                          existing: null,
                          label: 'L’intro en Em7',
                          resources: ['P1'],
                          general: false,
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            model: 'gemini-test-001',
            usage: { inputTokens: 10, outputTokens: 5 },
          }),
      },
      store,
    );
    const response = await handleRequest(pathRequest(BODY), makeEnv(), deps);
    expect(response.status).toBe(200);
    const body = await response.json<{ skills: Array<{ items: unknown[] }> }>();
    expect(body.skills[0]?.items).toEqual([
      {
        label: 'L’intro en Em7',
        existing_item_id: null,
        general: false,
        resources: [
          {
            entry_id: SOURCE.id,
            file_id: IDS.session,
            page: 2,
            transcript_id: null,
            start_s: null,
            label: 'tab.pdf, p. 2',
          },
        ],
      },
    ]);
    expect(store.fileWithAi).not.toHaveBeenCalled();
  });

  it('says when there is nothing to read, or no such space', async () => {
    const empty = await handleRequest(
      pathRequest(BODY),
      makeEnv(),
      makeDeps({}, fakeStore({ entry: SOURCE })),
    );
    expect(empty.status).toBe(400);
    expect((await empty.json<{ error: { message: string } }>()).error.message).toContain(
      'Rien à lire ici',
    );
    const missing = await handleRequest(
      pathRequest({ ...BODY, space_id: IDS.session }),
      makeEnv(),
      makeDeps({}, fakeStore({ entry: SOURCE, pages })),
    );
    expect(missing.status).toBe(404);
  });
});

describe('POST /youtube/playlist', () => {
  function playlistRequest(body: unknown) {
    return new Request('https://api.example.workers.dev/youtube/playlist', {
      method: 'POST',
      headers: {
        Origin: APP_ORIGIN,
        Authorization: 'Bearer valid-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  const PLAYLIST = {
    id: 'PLabcdefghijkl',
    title: 'Cours de japonais !',
    channel: 'Julien',
    videos: [{ video_id: 'aaaaaaaaaaa', title: 'Leçon 1', position: 1 }],
    truncated: false,
  };

  it('reads the playlist with the key of the Worker, signed in', async () => {
    const deps = makeDeps();
    deps.readPlaylist = vi.fn(() => Promise.resolve(PLAYLIST));
    const response = await handleRequest(
      playlistRequest({ url: 'https://www.youtube.com/playlist?list=PLabcdefghijkl' }),
      makeEnv({ YOUTUBE_API_KEY: 'youtube-key' }),
      deps,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(PLAYLIST);
    expect(deps.readPlaylist).toHaveBeenCalledWith('PLabcdefghijkl', 'youtube-key');
  });

  it('says what is wrong: no key, no playlist, a wrong address, the quota', async () => {
    const deps = makeDeps();
    const url = { url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa&list=PLabcdefghijkl' };
    const noKey = await handleRequest(playlistRequest(url), makeEnv(), deps);
    expect(noKey.status).toBe(503);
    expect(await noKey.json()).toMatchObject({ error: { code: 'youtube_unavailable' } });

    const env = makeEnv({ YOUTUBE_API_KEY: 'youtube-key' });
    expect((await handleRequest(playlistRequest(url), env, deps)).status).toBe(404);
    const wrong = await handleRequest(playlistRequest({ url: 'https://example.com' }), env, deps);
    expect(wrong.status).toBe(400);

    deps.readPlaylist = vi.fn(() => Promise.reject(new YoutubeError('quota')));
    const spent = await handleRequest(playlistRequest(url), env, deps);
    expect(spent.status).toBe(429);
    expect(await spent.json()).toMatchObject({ error: { code: 'youtube_quota' } });
  });
});

describe('transcribe', () => {
  function transcribeRequest(
    query: string,
    body: BodyInit | null = new Uint8Array([0xff, 0xf1, 1, 2, 3]),
    type = 'audio/wav',
  ): Request {
    return new Request(`https://api.example.workers.dev/transcribe?${query}`, {
      method: 'POST',
      headers: { Origin: APP_ORIGIN, Authorization: 'Bearer valid-token', 'Content-Type': type },
      body,
    });
  }

  const transcribed = {
    data: {
      language: 'fr',
      segments: [{ start: '00:02', end: '00:06', text: 'Bonjour et bienvenue.' }],
    },
    model: 'gemini-test-001',
    usage: { inputTokens: 19_200, outputTokens: 40 },
  };

  it('sends the sound to the AI and answers its segments, at the time of the recording', async () => {
    const transcribe = vi.fn<NonNullable<AiProvider['transcribe']>>(() =>
      Promise.resolve(transcribed),
    );
    const deps = makeDeps({ transcribe });
    const response = await handleRequest(
      transcribeRequest('start=600&duration=598.5&language=fr&topic=Les%20%20hiragana%20'),
      makeEnv(),
      deps,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      language: 'fr',
      segments: [{ start_s: 602, end_s: 606, text: 'Bonjour et bienvenue.' }],
    });
    const input = transcribe.mock.calls[0]?.[0];
    expect(input?.mimeType).toBe('audio/wav');
    expect(new Uint8Array(input?.audio ?? new ArrayBuffer(0))).toEqual(
      new Uint8Array([0xff, 0xf1, 1, 2, 3]),
    );
    expect(input?.prompt).toContain('Cet extrait dure 9:59.');
    expect(input?.prompt).toContain('« fr »');
    expect(input?.prompt).toContain('« Les hiragana »');
    expect(deps.store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'transcribe', ok: true, inputTokens: 19_200 }),
    );
  });

  it('refuses a request it cannot read, and a chunk too long or too big', async () => {
    const deps = makeDeps({ transcribe: () => Promise.resolve(transcribed) });
    const status = async (request: Request) =>
      (await handleRequest(request, makeEnv(), deps)).status;
    expect(await status(transcribeRequest('duration=60'))).toBe(400);
    expect(await status(transcribeRequest('start=0&duration=0'))).toBe(400);
    expect(await status(transcribeRequest('start=0&duration=900'))).toBe(400);
    expect(await status(transcribeRequest('start=-1&duration=60'))).toBe(400);
    expect(await status(transcribeRequest('start=0&duration=60', null))).toBe(400);
    expect(await status(transcribeRequest('start=0&duration=60', undefined, 'video/mp4'))).toBe(
      400,
    );
    expect(await status(transcribeRequest('start=0&duration=60&language=<x>'))).toBe(400);
    expect(await status(transcribeRequest(`start=0&duration=60&topic=${'a'.repeat(201)}`))).toBe(
      400,
    );
    expect(
      await status(transcribeRequest('start=0&duration=60', new Uint8Array(24 * 1024 * 1024 + 1))),
    ).toBe(413);
    // A compressed stream has no length the AI can trust: only WAV is taken.
    expect(await status(transcribeRequest('start=0&duration=60', undefined, 'audio/aac'))).toBe(
      400,
    );
  });

  it('says when the AI answers wrong or is out of quota', async () => {
    const wrong = await handleRequest(
      transcribeRequest('start=0&duration=60'),
      makeEnv(),
      makeDeps({ transcribe: () => Promise.resolve({ ...transcribed, data: { segments: 3 } }) }),
    );
    expect(wrong.status).toBe(502);
    expect(await wrong.json()).toMatchObject({
      error: { code: 'ai_error', message: 'L’IA a répondu de travers. Réessaie.' },
    });

    const spent = await handleRequest(
      transcribeRequest('start=0&duration=60'),
      makeEnv(),
      makeDeps({ transcribe: () => Promise.reject(new AiQuotaError()) }),
    );
    expect(spent.status).toBe(429);
    expect(await spent.json()).toMatchObject({ error: { code: 'ai_quota' } });

    const busy = await handleRequest(
      transcribeRequest('start=0&duration=60'),
      makeEnv(),
      makeDeps({
        transcribe: () => Promise.reject(new AiProviderError('Gemini a répondu 503', 503)),
      }),
    );
    expect(busy.status).toBe(503);
  });
});

describe('YouTube videos', () => {
  function videosRequest(body: unknown): Request {
    return new Request('https://api.example.workers.dev/youtube/videos', {
      method: 'POST',
      headers: {
        Origin: APP_ORIGIN,
        Authorization: 'Bearer valid-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  function videoRequest(body: unknown): Request {
    return new Request('https://api.example.workers.dev/transcribe/youtube', {
      method: 'POST',
      headers: {
        Origin: APP_ORIGIN,
        Authorization: 'Bearer valid-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  const VIDEO = { video_id: 'jNQXAC9IVRw', title: 'Me at the zoo', duration_s: 19, blocker: null };

  it('reads the videos once each, with the key of the Worker', async () => {
    const deps = makeDeps();
    deps.readVideos = vi.fn(() => Promise.resolve([VIDEO]));
    const env = makeEnv({ YOUTUBE_API_KEY: 'youtube-key' });
    const response = await handleRequest(
      videosRequest({ ids: ['jNQXAC9IVRw', 'jNQXAC9IVRw'] }),
      env,
      deps,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ videos: [VIDEO] });
    expect(deps.readVideos).toHaveBeenCalledWith(['jNQXAC9IVRw'], 'youtube-key');

    expect((await handleRequest(videosRequest({ ids: ['court'] }), env, deps)).status).toBe(400);
    const noKey = await handleRequest(videosRequest({ ids: ['jNQXAC9IVRw'] }), makeEnv(), deps);
    expect(noKey.status).toBe(503);
    deps.readVideos = vi.fn(() => Promise.reject(new YoutubeError('quota')));
    const spent = await handleRequest(videosRequest({ ids: ['jNQXAC9IVRw'] }), env, deps);
    expect(await spent.json()).toMatchObject({ error: { code: 'youtube_quota' } });
  });

  it('has the AI watch a stretch of the video from its link, timed from the start', async () => {
    const transcribeVideo = vi.fn<NonNullable<AiProvider['transcribeVideo']>>(() =>
      Promise.resolve({
        data: {
          language: 'ja',
          segments: [{ start: '10:02', end: '10:07', text: 'こんにちは。' }],
        },
        model: 'gemini-test-001',
        usage: { inputTokens: 51_000, outputTokens: 40 },
      }),
    );
    const deps = makeDeps({ transcribeVideo });
    const response = await handleRequest(
      videoRequest({
        video_id: 'jNQXAC9IVRw',
        start_s: 600,
        end_s: 1200,
        language: null,
        topic: 'Les hiragana',
      }),
      makeEnv(),
      deps,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      language: 'ja',
      segments: [{ start_s: 602, end_s: 607, text: 'こんにちは。' }],
      exact_times: true,
    });
    const input = transcribeVideo.mock.calls[0]?.[0];
    expect(input).toMatchObject({
      url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
      startS: 600,
      endS: 1200,
      thinking: 'low',
    });
    expect(input?.prompt).toContain('de 10:00 à 20:00');
    expect(input?.prompt).toContain('« Les hiragana »');
    expect(deps.store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'transcribe', ok: true, inputTokens: 51_000 }),
    );
  });

  it('asks the models that tell the times right, each once, then the one of the app', async () => {
    const deps = makeDeps();
    const asked: string[] = [];
    const createAi = vi.fn<Deps['createAi']>((config, options) => ({
      generateText: vi.fn(),
      generateStructured: vi.fn(),
      transcribeVideo: (input) => {
        const model = options?.model ?? config.GEMINI_MODEL;
        asked.push(`${model}, ${input.thinking ?? 'sans consigne'}`);
        if (model === 'gemini-4-hydrogen') return Promise.reject(new AiQuotaError('day'));
        if (model === 'gemini-3.8-flash') {
          return Promise.reject(new AiProviderError('Gemini a répondu 503', 503));
        }
        return Promise.resolve({
          data: { language: 'en', segments: [{ start: '0:04', end: '0:06', text: 'Trunks.' }] },
          model: 'gemini-test-001',
          usage: { inputTokens: 51_000, outputTokens: 40 },
        });
      },
    }));
    deps.createAi = createAi;
    const response = await handleRequest(
      videoRequest({
        video_id: 'jNQXAC9IVRw',
        start_s: 0,
        end_s: 19,
        language: null,
        topic: null,
      }),
      makeEnv(),
      deps,
    );
    expect(response.status).toBe(200);
    // Its times are not those of a model that tells them right: the app says so.
    expect(await response.json()).toEqual({
      language: 'en',
      segments: [{ start_s: 4, end_s: 6, text: 'Trunks.' }],
      exact_times: false,
    });
    expect(asked).toEqual([
      'gemini-4-hydrogen, low',
      'gemini-3.8-flash, low',
      'gemini-test, sans consigne',
    ]);
    // Each of the first two has a few minutes and one attempt: another one waits behind.
    expect(createAi.mock.calls.map(([, options]) => options)).toEqual([
      { model: 'gemini-4-hydrogen', timeoutMs: 240_000, retryDelays: [] },
      { model: 'gemini-3.8-flash', timeoutMs: 240_000, retryDelays: [] },
      undefined,
    ]);
    expect(
      vi.mocked(deps.store.logUsage).mock.calls.map(([usage]) => [usage.model, usage.ok]),
    ).toEqual([
      ['gemini-4-hydrogen', false],
      ['gemini-3.8-flash', false],
      ['gemini-test-001', true],
    ]);
  });

  it('leaves a video watched again to the models that tell the times right', async () => {
    const asked: string[] = [];
    const deps = makeDeps();
    let period: 'day' | 'minute' = 'day';
    deps.createAi = (config, options) => ({
      generateText: vi.fn(),
      generateStructured: vi.fn(),
      transcribeVideo: () => {
        asked.push(options?.model ?? config.GEMINI_MODEL);
        return Promise.reject(new AiQuotaError(period));
      },
    });
    const again = () =>
      handleRequest(
        videoRequest({
          video_id: 'jNQXAC9IVRw',
          start_s: 0,
          end_s: 19,
          language: 'en',
          topic: null,
          exact_only: true,
        }),
        makeEnv(),
        deps,
      );
    const spent = await again();
    expect(asked).toEqual(['gemini-4-hydrogen', 'gemini-3.8-flash']);
    expect(spent.status).toBe(429);
    // The app's own model still has calls: the message speaks of these only.
    expect(await spent.json()).toEqual({
      error: {
        code: 'ai_quota',
        message: 'Les modèles les plus précis ont atteint leur quota du jour (retour vers 9 h).',
      },
    });
    period = 'minute';
    expect(await (await again()).json()).toMatchObject({ error: { code: 'rate_limited' } });
  });

  it('asks once the model of the app, should it be one that tells the times right', async () => {
    const deps = makeDeps({ transcribeVideo: () => Promise.reject(new AiQuotaError()) });
    const env = makeEnv({ GEMINI_MODEL: 'gemini-4-hydrogen' });
    const body = {
      video_id: 'jNQXAC9IVRw',
      start_s: 0,
      end_s: 19,
      language: null,
      topic: null,
    };
    expect((await handleRequest(videoRequest(body), env, deps)).status).toBe(429);
    expect(vi.mocked(deps.store.logUsage).mock.calls.map(([usage]) => usage.model)).toEqual([
      'gemini-3.8-flash',
      'gemini-4-hydrogen',
    ]);

    // The last one asked, and its times can be trusted all the same.
    deps.createAi = (_config, options) => ({
      generateText: vi.fn(),
      generateStructured: vi.fn(),
      transcribeVideo: () =>
        options?.model
          ? Promise.reject(new AiQuotaError())
          : Promise.resolve({
              data: { language: 'en', segments: [] },
              model: 'gemini-4-hydrogen',
              usage: { inputTokens: 51_000, outputTokens: 4 },
            }),
    });
    const answer = await handleRequest(videoRequest(body), env, deps);
    expect(await answer.json()).toMatchObject({ exact_times: true });
  });

  it('refuses a stretch it cannot read, and says when the AI is out of quota', async () => {
    const deps = makeDeps({ transcribeVideo: () => Promise.reject(new AiQuotaError()) });
    const status = async (body: unknown) =>
      (await handleRequest(videoRequest(body), makeEnv(), deps)).status;
    const stretch = {
      video_id: 'jNQXAC9IVRw',
      start_s: 0,
      end_s: 600,
      language: null,
      topic: null,
    };
    expect(await status({ ...stretch, end_s: 0 })).toBe(400);
    expect(await status({ ...stretch, end_s: 900 })).toBe(400);
    expect(await status({ ...stretch, video_id: 'x' })).toBe(400);
    expect(await status({ ...stretch, language: '<x>' })).toBe(400);
    const spent = await handleRequest(videoRequest(stretch), makeEnv(), deps);
    expect(spent.status).toBe(429);
    // All of them, not the precise ones only; the app says itself that what is done is kept.
    expect(await spent.json()).toEqual({
      error: { code: 'ai_quota', message: 'Quota IA du jour atteint (retour vers 9 h).' },
    });
  });
});

describe('POST /training/generate', () => {
  const BODY = {
    space_id: IDS.guitare,
    skill_id: IDS.accords,
    entry_id: null,
    item_id: IDS.em7,
    format: 'practical',
    count: 1,
    difficulty: 'easy',
    request: null,
    now: NOW,
  };

  function trainingRequest(body: unknown) {
    return new Request('https://api.example.workers.dev/training/generate', {
      method: 'POST',
      headers: {
        Origin: APP_ORIGIN,
        Authorization: 'Bearer valid-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  const challenge = {
    title: 'Em7 → G',
    exercises: [
      {
        prompt: 'Enchaîne Em7 → G 20 fois à 70 bpm.',
        choices: [],
        answer: '20 fois sans t’arrêter.',
        explanation: 'Garde le majeur en place.',
        rubric: '',
        // Em7 → G is second in the list, which keeps its order.
        targets: ['i2'],
        sources: [],
        general: true,
      },
    ],
  };

  function answeringWith(data: unknown) {
    return {
      generateStructured: () =>
        Promise.resolve({
          data,
          model: 'gemini-test-001',
          usage: { inputTokens: 10, outputTokens: 5 },
        }),
    };
  }

  it('writes a training and stores nothing', async () => {
    const store = fakeStore({ entry: CHORDS_ENTRY, skillItems: { [IDS.accords]: CHORDS_ITEMS } });
    const deps = makeDeps(answeringWith(challenge), store);
    const response = await handleRequest(trainingRequest(BODY), makeEnv(), deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      title: 'Em7 → G',
      knowledge: 'base_general',
      items: [
        {
          kind: 'practical',
          prompt: { text: 'Enchaîne Em7 → G 20 fois à 70 bpm.', general: true },
          expected: { answer: '20 fois sans t’arrêter.', explanation: 'Garde le majeur en place.' },
          rubric: '20 fois sans t’arrêter.',
          targets: [IDS.em7],
          citations: [],
        },
      ],
    });
  });

  it('refuses a request without a target, an unknown skill, and a bad answer', async () => {
    const store = fakeStore({ entry: CHORDS_ENTRY, skillItems: { [IDS.accords]: CHORDS_ITEMS } });
    const deps = makeDeps(answeringWith({ title: 'x', exercises: [] }), store);
    expect(
      (await handleRequest(trainingRequest({ ...BODY, skill_id: null }), makeEnv(), deps)).status,
    ).toBe(400);
    const unknown = await handleRequest(
      trainingRequest({ ...BODY, skill_id: IDS.katakana }),
      makeEnv(),
      deps,
    );
    expect(unknown.status).toBe(404);
    const bad = await handleRequest(trainingRequest(BODY), makeEnv(), deps);
    expect(bad.status).toBe(502);
    expect(await bad.json()).toMatchObject({ error: { code: 'ai_error' } });
  });

  it('takes the exercises of a file of an entry, and says when its pages hold none', async () => {
    const PDF = '00000000-0000-4000-8000-000000000206';
    const sheet = { ...CHORDS_ENTRY, system_kind: null, title: 'Fiche 3' };
    const store = fakeStore({
      entry: sheet,
      pages: {
        [sheet.id]: [
          {
            file_id: PDF,
            file_name: 'fiche.pdf',
            kind: 'pdf',
            page: 1,
            text: '1. Traduis : le chat.',
          },
        ],
      },
    });
    const body = { ...BODY, skill_id: null, entry_id: sheet.id, item_id: null, file_id: PDF };
    const taken = {
      title: 'Fiche 3',
      exercises: [
        {
          label: '1.',
          page: 1,
          kind: 'translation',
          prompt: 'Traduis : le chat.',
          choices: [],
          answer: 'ねこ',
          from_key: false,
          rubric: '',
          explanation: '',
          targets: [],
        },
      ],
    };
    const ok = await handleRequest(
      trainingRequest(body),
      makeEnv(),
      makeDeps(answeringWith(taken), store),
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({
      items: [{ kind: 'translation', prompt: { label: '1.' }, expected: { answer_source: 'ai' } }],
    });
    const none = await handleRequest(
      trainingRequest(body),
      makeEnv(),
      makeDeps(answeringWith({ title: 'x', exercises: [] }), store),
    );
    expect(none.status).toBe(422);
    expect(await none.json()).toMatchObject({ error: { code: 'bad_request' } });
  });

  it('says when the quota of the day is spent', async () => {
    const store = fakeStore({ entry: CHORDS_ENTRY, skillItems: { [IDS.accords]: CHORDS_ITEMS } });
    const deps = makeDeps({ generateStructured: () => Promise.reject(new AiQuotaError()) }, store);
    const response = await handleRequest(trainingRequest(BODY), makeEnv(), deps);
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ error: { code: 'ai_quota' } });
  });
});

describe('POST /training/correct', () => {
  const TRAINING = '00000000-0000-4000-8000-000000000201';
  const ITEM = '00000000-0000-4000-8000-000000000301';
  const stored: TrainingToCorrect = {
    id: TRAINING,
    title: 'Phrases',
    done: false,
    items: [
      {
        id: ITEM,
        position: 1,
        kind: 'translation',
        prompt: { text: 'Traduis : le chat dort.' },
        expected: { answer: 'ねこがねる' },
        rubric: null,
        citations: [],
        answer: { text: 'neko wa neru' },
        result: null,
      },
    ],
  };

  function correctRequest(body: unknown) {
    return new Request('https://api.example.workers.dev/training/correct', {
      method: 'POST',
      headers: {
        Origin: APP_ORIGIN,
        Authorization: 'Bearer valid-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  const answer = {
    corrections: [{ exercise: 'e1', result: 'partial', feedback: 'Avec が.', read: '', photo: 0 }],
  };

  it('corrects the answers and stores nothing', async () => {
    const deps = makeDeps(
      {
        generateStructured: () =>
          Promise.resolve({
            data: answer,
            model: 'gemini-test-001',
            usage: { inputTokens: 1, outputTokens: 1 },
          }),
      },
      fakeStore({ training: stored }),
    );
    const response = await handleRequest(
      correctRequest({ training_id: TRAINING, photo_ids: [] }),
      makeEnv(),
      deps,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      corrections: [
        { item_id: ITEM, result: 'partial', feedback: 'Avec が.', read: null, file_id: null },
      ],
    });
  });

  it('refuses a bad request, a missing or finished training, a bad photo; keeps the answers at the quota', async () => {
    const ok = {
      generateStructured: () =>
        Promise.resolve({
          data: answer,
          model: 'gemini-test-001',
          usage: { inputTokens: 1, outputTokens: 1 },
        }),
    };
    const send = (deps: ReturnType<typeof makeDeps>, body: unknown) =>
      handleRequest(correctRequest(body), makeEnv(), deps);
    const valid = { training_id: TRAINING, photo_ids: [] };
    expect(
      (await send(makeDeps(ok, fakeStore({ training: stored })), { photo_ids: [] })).status,
    ).toBe(400);
    expect((await send(makeDeps(ok, fakeStore({ training: null })), valid)).status).toBe(404);
    expect(
      (await send(makeDeps(ok, fakeStore({ training: { ...stored, done: true } })), valid)).status,
    ).toBe(409);
    const paper = {
      ...stored,
      items: stored.items.map((one) => ({ ...one, answer: { text: '', paper: true } })),
    };
    expect(
      (await send(makeDeps(ok, fakeStore({ training: paper })), { ...valid, photo_ids: [ITEM] }))
        .status,
    ).toBe(400);
    const quota = await send(
      makeDeps(
        { generateStructured: () => Promise.reject(new AiQuotaError()) },
        fakeStore({ training: stored }),
      ),
      valid,
    );
    expect(quota.status).toBe(429);
    const body = await quota.json<{ error: { code: string; message: string } }>();
    expect(body.error.code).toBe('ai_quota');
    expect(body.error.message).toContain('Tes réponses sont gardées.');
  });
});

describe('POST /search/meaning', () => {
  function meaningRequest(body: unknown, token = 'valid-token') {
    return new Request('https://api.example.workers.dev/search/meaning', {
      method: 'POST',
      headers: {
        Origin: APP_ORIGIN,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  const CLOSE = {
    entry_id: IDS.wonderwall,
    type_id: '00000000-0000-4000-8000-0000000000e8',
    title: 'Spring Arm',
    fields: {},
    space_ids: [],
    excerpt: 'Le bras qui tient la caméra.',
    similarity: 0.78,
  };

  function printing(): Partial<AiProvider> {
    return {
      embed: vi.fn((input: { texts: string[] }) =>
        Promise.resolve({ vectors: input.texts.map(() => [1, 0]), model: 'gemini-embedding-2' }),
      ),
    };
  }

  it('gives the entries close in meaning, in the space asked for', async () => {
    const store = fakeStore({
      meaning: [CLOSE, { ...CLOSE, entry_id: IDS.katakana, similarity: 0.3 }],
    });
    const deps = makeDeps(printing(), store);
    const response = await handleRequest(
      meaningRequest({ query: 'régler la caméra', space_id: IDS.japonais }),
      makeEnv(),
      deps,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ results: [CLOSE] });
    expect(store.searchMeaning).toHaveBeenCalledWith([1, 0], 'gemini-embedding-2', {
      spaceId: IDS.japonais,
      typeId: null,
      limit: 8,
    });
  });

  it('gives none when Gemini does not answer, and refuses a bad request or a stranger', async () => {
    const failing = makeDeps({ embed: () => Promise.reject(new AiQuotaError('day')) });
    const response = await handleRequest(meaningRequest({ query: 'caméra' }), makeEnv(), failing);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ results: [] });

    const deps = makeDeps(printing());
    expect((await handleRequest(meaningRequest({ query: ' ' }), makeEnv(), deps)).status).toBe(400);
    expect(
      (await handleRequest(meaningRequest({ query: 'caméra' }, 'stranger'), makeEnv(), deps))
        .status,
    ).toBe(401);
  });
});
