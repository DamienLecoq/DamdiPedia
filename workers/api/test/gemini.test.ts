import { librarianAnswerSchema } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AiProviderError, AiQuotaError, isTransientAiError } from '../src/ai/errors';
import { createGeminiProvider, quotaPeriod, toBase64, toGeminiSchema } from '../src/ai/gemini';

const API_KEY = 'gemini-secret-key-value';

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function fakeFetch(status: number, body: unknown) {
  return vi.fn<typeof fetch>(() => Promise.resolve(jsonResponse(status, body)));
}

const QUOTA_FAILURE = 'type.googleapis.com/google.rpc.QuotaFailure';
const RETRY_INFO = 'type.googleapis.com/google.rpc.RetryInfo';

function quotaBody(quotaIds: string[], retry = true) {
  return {
    error: {
      code: 429,
      details: [
        { '@type': QUOTA_FAILURE, violations: quotaIds.map((quotaId) => ({ quotaId })) },
        ...(retry ? [{ '@type': RETRY_INFO, retryDelay: '34s' }] : []),
      ],
    },
  };
}

const minuteQuota = quotaBody(['GenerateRequestsPerMinutePerProjectPerModel-FreeTier']);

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

  it('tells the quota of the minute from the quota of the day', async () => {
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fakeFetch(429, minuteQuota),
    });
    const error = await provider.generateText({ prompt: 'Bonjour' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiQuotaError);
    expect((error as AiQuotaError).period).toBe('minute');
  });

  it('reports other failures without the key', async () => {
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fakeFetch(500, { error: { message: 'Internal' } }),
      retryDelays: [],
    });
    const error = await provider.generateText({ prompt: 'Bonjour' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiProviderError);
    expect((error as AiProviderError).status).toBe(500);
    expect((error as AiProviderError).message).not.toContain(API_KEY);
  });

  it('tries again after a passing failure, then gives up', async () => {
    const busy = { error: { message: 'This model is currently experiencing high demand.' } };
    const answer = { candidates: [{ content: { parts: [{ text: 'Oui.' }] } }] };
    const recovering = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(503, busy))
      .mockResolvedValueOnce(jsonResponse(200, answer));
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: recovering,
      retryDelays: [0, 0],
    });
    expect((await provider.generateText({ prompt: 'Bonjour' })).text).toBe('Oui.');
    expect(recovering).toHaveBeenCalledTimes(2);

    const overloaded = fakeFetch(503, busy);
    const error = await createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: overloaded,
      retryDelays: [0, 0],
    })
      .generateText({ prompt: 'Bonjour' })
      .catch((e: unknown) => e);
    expect(isTransientAiError(error)).toBe(true);
    expect((error as AiProviderError).status).toBe(503);
    expect(overloaded).toHaveBeenCalledTimes(3);
  });

  it('gives up a call Gemini keeps open without answering, without trying it again', async () => {
    const hanging = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error));
        }),
    );
    const error = await createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: hanging,
      retryDelays: [0, 0],
      timeoutMs: 20,
    })
      .generateText({ prompt: 'Bonjour' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiProviderError);
    expect((error as AiProviderError).status).toBe(504);
    expect(isTransientAiError(error)).toBe(true);
    expect(hanging).toHaveBeenCalledTimes(1);
  });

  it('does not try a refused call again', async () => {
    const refused = fakeFetch(400, { error: { message: 'Invalid JSON payload' } });
    const error = await createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: refused,
      retryDelays: [0, 0],
    })
      .generateText({ prompt: 'Bonjour' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiProviderError);
    expect(isTransientAiError(error)).toBe(false);
    expect(refused).toHaveBeenCalledTimes(1);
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

  it.each([
    ['gemini-3.5-flash-lite', 'low', { thinkingLevel: 'low' }],
    ['gemini-10-flash', 'high', { thinkingLevel: 'high' }],
    // Not asked: the least the model does by itself.
    ['gemini-3.5-flash-lite', undefined, undefined],
    // No levels before Gemini 3: naming one gets the call refused.
    ['gemini-2.5-flash-lite', 'low', undefined],
  ] as const)('%s, asked to think « %s »', async (model, thinking, sent) => {
    const fetchMock = fakeFetch(200, {
      candidates: [{ content: { parts: [{ text: '{"name":"Ana","age":3}' }] } }],
    });
    const provider = createGeminiProvider({ apiKey: API_KEY, model, fetch: fetchMock });

    await provider.generateStructured({ prompt: 'Qui ?', schema, thinking });

    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as {
      generationConfig: { thinkingConfig?: unknown };
    };
    expect(body.generationConfig.thinkingConfig).toEqual(sent);
  });

  it('watches a stretch of a video from its link, thinking as much as asked', async () => {
    const fetchMock = fakeFetch(200, {
      candidates: [{ content: { parts: [{ text: '{"name":"Ana","age":3}' }] } }],
    });
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-4-hydrogen',
      fetch: fetchMock,
    });
    const video = { url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', startS: 600, endS: 1200 };
    const sent = (call: number) =>
      JSON.parse(fetchMock.mock.calls[call]?.[1]?.body as string) as {
        contents: Array<{ parts: unknown[] }>;
        generationConfig: Record<string, unknown>;
      };

    await provider.transcribeVideo({ ...video, prompt: 'Transcris.', schema, thinking: 'low' });
    expect(sent(0).contents[0]?.parts).toEqual([
      {
        fileData: { fileUri: video.url },
        videoMetadata: { startOffset: '600s', endOffset: '1200s' },
      },
      { text: 'Transcris.' },
    ]);
    expect(sent(0).generationConfig).toMatchObject({
      mediaResolution: 'MEDIA_RESOLUTION_LOW',
      thinkingConfig: { thinkingLevel: 'low' },
    });

    await provider.transcribeVideo({ ...video, prompt: 'Transcris.', schema });
    expect(sent(1).generationConfig).not.toHaveProperty('thinkingConfig');
  });

  it('sends the pictures inline, before the prompt', async () => {
    const fetchMock = fakeFetch(200, {
      candidates: [{ content: { parts: [{ text: '{"name":"Ana","age":3}' }] } }],
    });
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fetchMock,
    });
    const picture = new TextEncoder().encode('photo').buffer;

    await provider.generateStructured({
      prompt: 'Lis la photo.',
      schema,
      images: [{ mimeType: 'image/jpeg', data: picture }],
    });

    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as {
      contents: Array<{ parts: unknown[] }>;
    };
    expect(body.contents[0]?.parts).toEqual([
      { inlineData: { mimeType: 'image/jpeg', data: btoa('photo') } },
      { text: 'Lis la photo.' },
    ]);
  });

  it('writes large pictures in base64 by chunks', () => {
    const bytes = new Uint8Array(70_000).map((_, index) => index % 256);
    expect(atob(toBase64(bytes.buffer))).toHaveLength(70_000);
    expect(atob(toBase64(bytes.buffer)).charCodeAt(69_999)).toBe(69_999 % 256);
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

describe('chat', () => {
  const tool = {
    name: 'search_entries',
    description: 'Cherche des fiches.',
    parameters: z.toJSONSchema(z.object({ query: z.string(), space: z.string().nullable() })),
  };

  it('declares the tools, sends the turns and reads the calls with their signature', async () => {
    const call = {
      functionCall: { name: 'search_entries', args: { query: 'katakana' } },
      thoughtSignature: 'c2ln',
    };
    const fetchMock = fakeFetch(200, {
      candidates: [{ content: { parts: [{ text: 'Je cherche.', thought: true }, call] } }],
      usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 4 },
      modelVersion: 'gemini-test-001',
    });
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fetchMock,
    });
    const contents = [{ role: 'user' as const, parts: [{ text: 'Où en suis-je ?' }] }];

    const result = await provider.chat({ system: 'Tu es la Mémoire.', contents, tools: [tool] });

    expect(result).toEqual({
      parts: [{ text: 'Je cherche.', thought: true }, call],
      text: '',
      calls: [{ name: 'search_entries', args: { query: 'katakana' } }],
      model: 'gemini-test-001',
      usage: { inputTokens: 30, outputTokens: 4 },
    });
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as Record<
      string,
      unknown
    >;
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'Tu es la Mémoire.' }] });
    expect(body.contents).toEqual(contents);
    expect(body.tools).toEqual([
      {
        functionDeclarations: [
          {
            name: 'search_entries',
            description: 'Cherche des fiches.',
            parametersJsonSchema: toGeminiSchema(tool.parameters),
          },
        ],
      },
    ]);
    expect(body.toolConfig).toBeUndefined();
  });

  it('forbids the tools when asked to answer, and reads the text', async () => {
    const fetchMock = fakeFetch(200, {
      candidates: [{ content: { parts: [{ text: 'Il te reste ' }, { text: 'deux choses.' }] } }],
      modelVersion: 'gemini-test-001',
    });
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fetchMock,
    });
    const result = await provider.chat({
      contents: [{ role: 'user', parts: [{ text: 'Et alors ?' }] }],
      tools: [tool],
      toolMode: 'none',
    });
    expect(result.text).toBe('Il te reste deux choses.');
    expect(result.calls).toEqual([]);
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as Record<
      string,
      unknown
    >;
    expect(body.toolConfig).toEqual({ functionCallingConfig: { mode: 'NONE' } });
  });

  it('rejects a turn with neither text nor call', async () => {
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fakeFetch(200, { candidates: [{ content: { parts: [] }, finishReason: 'SAFETY' }] }),
    });
    await expect(provider.chat({ contents: [], tools: [] })).rejects.toThrow('(SAFETY)');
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

describe('quotaPeriod', () => {
  it('reads the quota of the day', () => {
    expect(quotaPeriod(quotaBody(['GenerateRequestsPerDayPerProjectPerModel-FreeTier']))).toBe(
      'day',
    );
  });

  it('reads the quota of the minute', () => {
    expect(quotaPeriod(minuteQuota)).toBe('minute');
    expect(
      quotaPeriod(quotaBody(['GenerateContentInputTokensPerModelPerMinute-FreeTier'], false)),
    ).toBe('minute');
  });

  it('puts the day first when both are spent', () => {
    const ids = [
      'GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
      'GenerateRequestsPerDayPerProjectPerModel-FreeTier',
    ];
    expect(quotaPeriod(quotaBody(ids))).toBe('day');
  });

  it('takes a retry delay alone for the minute', () => {
    expect(quotaPeriod(quotaBody([]))).toBe('minute');
  });

  it('assumes the day when it cannot tell', () => {
    expect(quotaPeriod({ error: { message: 'Resource exhausted' } })).toBe('day');
    expect(quotaPeriod(null)).toBe('day');
    expect(quotaPeriod('not json')).toBe('day');
  });
});

describe('transcribe', () => {
  const schema = z.toJSONSchema(z.object({ text: z.string() })) as Record<string, unknown>;
  const audio = new Uint8Array([0xff, 0xf1, 9, 8, 7]).buffer;
  const FILE = {
    name: 'files/abc123',
    uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc123',
  };

  /** The address a fetch was called with. */
  function urlOf(input: string | URL | Request): string {
    return typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  }

  function filesApi(state = 'ACTIVE', answer: unknown = { text: 'Bonjour' }) {
    return vi.fn<typeof fetch>((input, init) => {
      const url = urlOf(input);
      if (url.includes('/upload/v1beta/files')) {
        return Promise.resolve(
          new Response('{}', {
            status: 200,
            headers: { 'x-goog-upload-url': 'https://upload.example/session-1' },
          }),
        );
      }
      if (url === 'https://upload.example/session-1') {
        return Promise.resolve(jsonResponse(200, { file: { ...FILE, state } }));
      }
      if (url.endsWith(':generateContent')) {
        return Promise.resolve(
          jsonResponse(200, {
            candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }],
            usageMetadata: { promptTokenCount: 1920, candidatesTokenCount: 12 },
          }),
        );
      }
      if (url.endsWith('/files/abc123') && init?.method === 'DELETE') {
        return Promise.resolve(new Response('{}', { status: 200 }));
      }
      if (url.endsWith('/files/abc123')) {
        return Promise.resolve(jsonResponse(200, { ...FILE, state: 'ACTIVE' }));
      }
      return Promise.resolve(jsonResponse(404, { error: { message: 'unknown' } }));
    });
  }

  it('sends the sound to the Files API, asks for its transcript, then deletes it', async () => {
    const fetchMock = filesApi();
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fetchMock,
    });

    const result = await provider.transcribe({
      audio,
      mimeType: 'audio/wav',
      prompt: 'Transcris-le.',
      system: 'Tu transcris.',
      schema,
    });

    expect(result.data).toEqual({ text: 'Bonjour' });
    expect(result.usage).toEqual({ inputTokens: 1920, outputTokens: 12 });
    const calls = fetchMock.mock.calls.map(([url, init]) => [urlOf(url), init?.method ?? 'GET']);
    expect(calls).toEqual([
      ['https://generativelanguage.googleapis.com/upload/v1beta/files', 'POST'],
      ['https://upload.example/session-1', 'POST'],
      [
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent',
        'POST',
      ],
      ['https://generativelanguage.googleapis.com/v1beta/files/abc123', 'DELETE'],
    ]);
    const start = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(start['X-Goog-Upload-Header-Content-Length']).toBe('5');
    expect(start['X-Goog-Upload-Header-Content-Type']).toBe('audio/wav');
    expect(start['x-goog-api-key']).toBe(API_KEY);
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(audio);
    const body = JSON.parse(fetchMock.mock.calls[2]?.[1]?.body as string) as {
      contents: { parts: unknown[] }[];
      generationConfig: Record<string, unknown>;
    };
    expect(body.contents[0]?.parts).toEqual([
      { fileData: { mimeType: 'audio/wav', fileUri: FILE.uri } },
      { text: 'Transcris-le.' },
    ]);
    expect(body.generationConfig.responseMimeType).toBe('application/json');
  });

  it('waits for a file being processed', async () => {
    const fetchMock = filesApi('PROCESSING');
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fetchMock,
    });
    await provider.transcribe({ audio, mimeType: 'audio/wav', prompt: 'p', schema });
    expect(fetchMock.mock.calls.map(([url]) => urlOf(url))).toContain(
      'https://generativelanguage.googleapis.com/v1beta/files/abc123',
    );
  });

  it('deletes the sound even when the answer is unreadable', async () => {
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = urlOf(input);
      if (url.includes('/upload/v1beta/files')) {
        return Promise.resolve(
          new Response('{}', { headers: { 'x-goog-upload-url': 'https://upload.example/s' } }),
        );
      }
      if (url === 'https://upload.example/s') {
        return Promise.resolve(jsonResponse(200, { file: { ...FILE, state: 'ACTIVE' } }));
      }
      if (init?.method === 'DELETE') return Promise.resolve(new Response('{}'));
      return Promise.resolve(
        jsonResponse(200, { candidates: [{ content: { parts: [{ text: 'non' }] } }] }),
      );
    });
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fetchMock,
    });
    await expect(
      provider.transcribe({ audio, mimeType: 'audio/wav', prompt: 'p', schema }),
    ).rejects.toBeInstanceOf(AiProviderError);
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('DELETE');
  });

  it('says the quota is used up when the Files API refuses', async () => {
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fakeFetch(429, minuteQuota),
    });
    await expect(
      provider.transcribe({ audio, mimeType: 'audio/wav', prompt: 'p', schema }),
    ).rejects.toBeInstanceOf(AiQuotaError);
  });
});

describe('embed', () => {
  it('asks for the prints of a batch of texts and brings each to a length of 1', async () => {
    const fetchMock = fakeFetch(200, {
      embeddings: [{ values: [3, 4, 0] }, { values: [0, 0, 2] }],
    });
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fetchMock,
    });

    const result = await provider.embed({ texts: ['title: A | text: a', 'b'], dimensions: 3 });

    expect(result).toEqual({
      vectors: [
        [0.6, 0.8, 0],
        [0, 0, 1],
      ],
      model: 'gemini-embedding-2',
    });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:batchEmbedContents',
    );
    expect(new Headers(init?.headers).get('x-goog-api-key')).toBe(API_KEY);
    expect(JSON.parse(init?.body as string)).toEqual({
      requests: [
        {
          model: 'models/gemini-embedding-2',
          content: { parts: [{ text: 'title: A | text: a' }] },
          outputDimensionality: 3,
        },
        {
          model: 'models/gemini-embedding-2',
          content: { parts: [{ text: 'b' }] },
          outputDimensionality: 3,
        },
      ],
    });
  });

  it('refuses an answer that does not give one print of the right size per text', async () => {
    const short = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fakeFetch(200, { embeddings: [{ values: [1, 0] }] }),
    });
    await expect(short.embed({ texts: ['a', 'b'], dimensions: 2 })).rejects.toBeInstanceOf(
      AiProviderError,
    );
    const wrongSize = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fakeFetch(200, { embeddings: [{ values: [1, 0, 0] }] }),
    });
    await expect(wrongSize.embed({ texts: ['a'], dimensions: 2 })).rejects.toBeInstanceOf(
      AiProviderError,
    );
  });

  it('turns a 429 into a quota error', async () => {
    const provider = createGeminiProvider({
      apiKey: API_KEY,
      model: 'gemini-test',
      fetch: fakeFetch(429, minuteQuota),
    });
    const error = await provider.embed({ texts: ['a'], dimensions: 2 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiQuotaError);
    expect((error as AiQuotaError).period).toBe('minute');
  });
});
