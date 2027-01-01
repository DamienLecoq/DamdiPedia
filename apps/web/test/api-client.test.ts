import type { WebEnv } from '@damdipedia/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/lib/api';
import type { AppSupabaseClient } from '../src/lib/supabase';
import { apiErrorsText } from '../src/texts/errors';

// How the app reads the answers of the `api` Worker.

const API = 'https://api.example.workers.dev';
const api = createApiClient(
  { VITE_API_URL: API } as WebEnv,
  {
    auth: {
      getSession: () => Promise.resolve({ data: { session: { access_token: 'user-token' } } }),
    },
  } as unknown as AppSupabaseClient,
);

function answers(status: number, body: string) {
  const fetch = vi.fn((_url: string, _init?: RequestInit) =>
    Promise.resolve(new Response(body, { status })),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const STRETCH = { video_id: 'jNQXAC9IVRw', start_s: 0, end_s: 19, language: null, topic: null };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a stretch of a video, which takes minutes', () => {
  it('is read after the spaces that kept the connection awake', async () => {
    const fetch = answers(200, '     {"language":"en","segments":[],"exact_times":true}');
    expect(await api.transcribeVideo(STRETCH)).toEqual({
      language: 'en',
      segments: [],
      exact_times: true,
    });
    expect(fetch.mock.calls[0]?.[0]).toBe(`${API}/transcribe/youtube`);
    expect(JSON.parse(fetch.mock.calls[0]?.[1]?.body as string)).toEqual(STRETCH);
  });

  it('tells an error that came too late for its status', async () => {
    answers(200, '  {"error":{"code":"ai_quota","message":"Quota atteint."}}');
    await expect(api.transcribeVideo(STRETCH)).rejects.toMatchObject({
      code: 'ai_quota',
      message: 'Quota atteint.',
    });
    answers(429, '{"error":{"code":"ai_quota","message":"Quota atteint."}}');
    await expect(api.transcribeVideo(STRETCH)).rejects.toMatchObject({ code: 'ai_quota' });
    answers(502, 'Bad gateway');
    await expect(api.transcribeVideo(STRETCH)).rejects.toMatchObject({
      code: 'unknown',
      message: apiErrorsText.unexpected(502),
    });
  });

  it('is awaited longer than the other answers', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    answers(200, '{"language":null,"segments":[]}');
    await api.transcribeVideo(STRETCH);
    answers(200, '{"text":"Oui.","model":"gemini-test"}');
    await api.aiTest();
    expect(timeout.mock.calls).toEqual([[720_000], [180_000]]);
  });
});
