import { describe, expect, it, vi } from 'vitest';
import { AiProviderError, AiQuotaError } from '../src/ai/errors';
import { createGeminiProvider } from '../src/ai/gemini';

const API_KEY = 'gemini-secret-key-value';

function fakeFetch(status: number, body: unknown) {
  return vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
}

describe('createGeminiProvider', () => {
  it('sends the prompt with the key in a header and reads the answer', async () => {
    const fetchMock = fakeFetch(200, {
      candidates: [
        {
          content: {
            parts: [
              { text: 'Je réfléchis…', thought: true },
              { text: 'Oui, ' },
              { text: 'je te reçois.' },
            ],
          },
        },
      ],
      usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 7 },
      modelVersion: 'gemini-test-001',
    });
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'models/gemini-test',
      fetch: fetchMock,
    });

    const result = await provider.generateText({ prompt: 'Bonjour', system: 'Sois bref.' });

    expect(result).toEqual({
      text: 'Oui, je te reçois.',
      model: 'gemini-test-001',
      usage: { inputTokens: 12, outputTokens: 7 },
    });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent',
    );
    expect(url).not.toContain(API_KEY);
    expect(new Headers(init?.headers).get('x-goog-api-key')).toBe(API_KEY);
    expect(JSON.parse(init?.body as string)).toEqual({
      systemInstruction: { parts: [{ text: 'Sois bref.' }] },
      contents: [{ role: 'user', parts: [{ text: 'Bonjour' }] }],
    });
  });

  it('turns a 429 into a quota error', async () => {
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fakeFetch(429, { error: { message: 'Resource exhausted' } }),
    });
    await expect(provider.generateText({ prompt: 'Bonjour' })).rejects.toBeInstanceOf(AiQuotaError);
  });

  it('reports other failures without the key', async () => {
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fakeFetch(500, { error: { message: 'Internal' } }),
    });
    const error = await provider.generateText({ prompt: 'Bonjour' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiProviderError);
    expect((error as AiProviderError).status).toBe(500);
    expect((error as AiProviderError).message).not.toContain(API_KEY);
  });

  it('rejects an empty answer', async () => {
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fakeFetch(200, { candidates: [{ content: { parts: [] } }] }),
    });
    await expect(provider.generateText({ prompt: 'Bonjour' })).rejects.toThrow('Réponse vide');
  });
});
