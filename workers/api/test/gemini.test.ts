import { librarianAnswerSchema } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AiProviderError, AiQuotaError } from '../src/ai/errors';
import { createGeminiProvider, toGeminiSchema } from '../src/ai/gemini';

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

  it('gives the reason of a refused call, without the key', async () => {
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fakeFetch(400, { error: { message: `Unknown name "foo" (key ${API_KEY})` } }),
    });
    const error = await provider.generateText({ prompt: 'Bonjour' }).catch((e: unknown) => e);
    expect((error as AiProviderError).message).toBe(
      'Gemini a répondu 400 : Unknown name "foo" (key ***)',
    );
  });
});

describe('generateStructured', () => {
  const schema = z.toJSONSchema(
    z.object({ name: z.string(), age: z.number().nullable() }),
  ) as Record<string, unknown>;

  it('asks for JSON that follows the schema and reads it', async () => {
    const fetchMock = fakeFetch(200, {
      candidates: [{ content: { parts: [{ text: '{"name":"Ana",' }, { text: '"age":null}' }] } }],
      usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 8, thoughtsTokenCount: 30 },
    });
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fetchMock,
    });

    const result = await provider.generateStructured({ prompt: 'Qui ?', schema });

    expect(result).toEqual({
      data: { name: 'Ana', age: null },
      model: 'gemini-test',
      usage: { inputTokens: 20, outputTokens: 38 },
    });
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as {
      generationConfig: Record<string, unknown>;
    };
    expect(body.generationConfig).toEqual({
      responseMimeType: 'application/json',
      responseJsonSchema: {
        type: 'object',
        properties: { name: { type: 'string' }, age: { type: ['number', 'null'] } },
        required: ['name', 'age'],
        additionalProperties: false,
      },
    });
  });

  it('refuses an answer that is not JSON', async () => {
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fakeFetch(200, { candidates: [{ content: { parts: [{ text: 'Voici :' }] } }] }),
    });
    await expect(provider.generateStructured({ prompt: 'Qui ?', schema })).rejects.toBeInstanceOf(
      AiProviderError,
    );
  });
});

describe('toGeminiSchema', () => {
  it('writes "a value or null" as a list of types, at every depth', () => {
    const schema = z.toJSONSchema(librarianAnswerSchema) as Record<string, unknown>;
    const converted = toGeminiSchema(schema);
    const text = JSON.stringify(converted);
    expect(text).not.toContain('anyOf');
    expect(text).not.toContain('$schema');
    expect(converted).toMatchObject({
      properties: {
        session: { properties: { duration_min: { type: ['number', 'null'] } } },
        operations: {
          type: 'array',
          items: {
            properties: {
              entry: { type: ['string', 'null'], description: expect.any(String) as string },
              op: { type: 'string', enum: ['create_entry', 'update_entry'] },
            },
          },
        },
      },
    });
  });

  it('keeps a real choice between schemas', () => {
    expect(
      toGeminiSchema({ anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'null' }] }),
    ).toEqual({ anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'null' }] });
  });
});
