import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorBody, json, whenReady } from '../src/http';

// An answer that may take minutes (a stretch of a video): what the app receives meanwhile.

const CORS = { 'Access-Control-Allow-Origin': 'https://app.example.test' };

function later(response: Response, ms: number): Promise<Response> {
  return new Promise((resolve) => setTimeout(() => resolve(response), ms));
}

describe('whenReady', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('lets a quick answer leave as it is, its status included', async () => {
    const refusal = json(429, errorBody('ai_quota', 'Quota atteint.'), CORS);
    const response = whenReady(later(refusal, 900), CORS, 1000);
    await vi.advanceTimersByTimeAsync(900);
    expect(await response).toBe(refusal);
    // Nothing goes on waiting behind it.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sends spaces while a long one is awaited, then its body: JSON all the same', async () => {
    const answer = json(200, { language: 'ja', segments: [] }, CORS);
    const response = whenReady(later(answer, 3500), CORS, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    const started = await response;
    expect(started.status).toBe(200);
    expect(started.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example.test');
    expect(started.headers.get('Content-Type')).toBe('application/json; charset=utf-8');

    const text = started.text();
    await vi.advanceTimersByTimeAsync(2500);
    // One as soon as it waits, then one a second: at 2 and 3 seconds.
    expect(await text).toBe('   {"language":"ja","segments":[]}');
    expect(JSON.parse(await text)).toEqual({ language: 'ja', segments: [] });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('tells by its body alone an error that comes late', async () => {
    const response = whenReady(
      later(json(429, errorBody('ai_quota', 'Quota atteint.'), CORS), 1500),
      CORS,
      1000,
    );
    await vi.advanceTimersByTimeAsync(1000);
    const started = await response;
    expect(started.status).toBe(200);
    const body = started.json();
    await vi.advanceTimersByTimeAsync(500);
    expect(await body).toEqual({ error: { code: 'ai_quota', message: 'Quota atteint.' } });
  });

  it('stops when the app is no longer there', async () => {
    const response = whenReady(later(json(200, {}), 5000), CORS, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    const started = await response;
    await started.body?.cancel();
    await vi.advanceTimersByTimeAsync(5000);
    expect(vi.getTimerCount()).toBe(0);
  });
});
