import { EMBEDDING_MODEL } from '@damdipedia/shared';
import type {
  AiImage,
  AiProvider,
  AiUsage,
  ChatInput,
  ChatPart,
  ChatResult,
  EmbedInput,
  EmbedResult,
  GenerateStructuredInput,
  GenerateStructuredResult,
  GenerateTextInput,
  GenerateTextResult,
  TranscribeInput,
  TranscribeVideoInput,
} from '@damdipedia/shared';
import { z } from 'zod';
import { AiProviderError, AiQuotaError, TRANSIENT_STATUSES, type QuotaPeriod } from './errors';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const GEMINI_UPLOAD_URL = 'https://generativelanguage.googleapis.com/upload/v1beta/files';

/** A file sent to Gemini's Files API: its name (files/…), its address, and whether it is ready. */
const uploadedFileSchema = z.object({
  name: z.string(),
  uri: z.string(),
  state: z.string().optional(),
});

const geminiResponseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            // Kept whole: a call carries its thought signature, sent back as it came.
            parts: z
              .array(
                z.looseObject({
                  text: z.string().optional(),
                  thought: z.boolean().optional(),
                  functionCall: z
                    .looseObject({
                      name: z.string(),
                      args: z.record(z.string(), z.unknown()).optional(),
                    })
                    .optional(),
                }),
              )
              .optional(),
          })
          .optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
  usageMetadata: z
    .object({
      promptTokenCount: z.number().optional(),
      candidatesTokenCount: z.number().optional(),
      thoughtsTokenCount: z.number().optional(),
    })
    .optional(),
  modelVersion: z.string().optional(),
});

/** The prints of a batch of texts, in their order. */
const embeddingsSchema = z.object({
  embeddings: z.array(z.object({ values: z.array(z.number()) })),
});

/** Prints come back in a second: a search does not wait long for them. */
const EMBED_TIMEOUT_MS = 20_000;

/** A print brought to a length of 1, so that prints compare by their dot product. */
function unit(values: number[]): number[] {
  const length = Math.hypot(...values);
  return length > 0 ? values.map((value) => value / length) : values;
}

export interface GeminiOptions {
  apiKey: string;
  model: string;
  fetch?: typeof fetch;
  /** The waits, in ms, before each new attempt after a passing failure (503…). */
  retryDelays?: readonly number[];
  /** How long one attempt may take, answer included, before it is given up. */
  timeoutMs?: number;
}

/** Two more attempts, 1 then 3 seconds later: Gemini's overloads are usually short. */
const RETRY_DELAYS: readonly number[] = [1000, 3000];

/**
 * Gemini sometimes keeps a call open without ever answering, instead of a 503. A call usually
 * takes 5 to 30 seconds, up to 50 when Gemini is busy: past 90, the answer is not coming. It
 * counts as a timeout (504), not tried again: the person has waited long enough.
 */
const TIMEOUT_MS = 90_000;

/**
 * Transcribing ten minutes of sound writes a long answer: up to 150 seconds, still within the
 * three minutes the app waits.
 */
const TRANSCRIBE_TIMEOUT_MS = 150_000;

/** Sending a chunk of sound (a few megabytes) to the Files API. */
const UPLOAD_TIMEOUT_MS = 60_000;

/** How long a file sent may stay "being processed" before the call is given up. */
const PROCESSING_WAITS: readonly number[] = [500, 1000, 1500, 2000, 3000, 4000];

/** Bytes in base64, as Gemini reads a picture sent inline: by chunks, to keep the stack small. */
export function toBase64(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

const geminiErrorSchema = z.object({ error: z.object({ message: z.string() }) });

/** What Google says of a refused call (google.rpc): the quotas hit, and when to try again. */
const quotaErrorSchema = z.object({
  error: z.object({
    details: z
      .array(
        z.looseObject({
          '@type': z.string().optional(),
          violations: z.array(z.looseObject({ quotaId: z.string().optional() })).optional(),
        }),
      )
      .optional(),
  }),
});

/**
 * Which limit refused a call (429): a quota of the day ("…PerDay…") waits for the next morning, one
 * of the minute ("…PerMinute…", or only a delay to wait) a minute. Without details, the day: the
 * app then offers to go on by hand.
 */
export function quotaPeriod(body: unknown): QuotaPeriod {
  const parsed = quotaErrorSchema.safeParse(body);
  if (!parsed.success) return 'day';
  const details = parsed.data.error.details ?? [];
  const ids = details.flatMap((detail) =>
    (detail.violations ?? []).map((violation) => violation.quotaId ?? ''),
  );
  if (ids.some((id) => /PerDay/i.test(id))) return 'day';
  if (ids.some((id) => /PerMinute/i.test(id))) return 'minute';
  const retry = details.some((detail) => detail['@type']?.endsWith('google.rpc.RetryInfo'));
  return retry ? 'minute' : 'day';
}

/** The reason Gemini gives for a refused call, for the logs: short, and never with the key. */
async function errorDetail(response: Response, apiKey: string): Promise<string> {
  const parsed = geminiErrorSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) return '';
  return parsed.data.error.message.split(apiKey).join('***').slice(0, 300);
}

type JsonSchema = Record<string, unknown>;

function isSchema(value: unknown): value is JsonSchema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The JSON Schema written by zod, in the form Gemini reads best: no `$schema`, and "a value or
 * null" as a type list (`["string", "null"]`) rather than an `anyOf`.
 */
export function toGeminiSchema(schema: JsonSchema): JsonSchema {
  const result: JsonSchema = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === '$schema' || key === '$id') continue;
    if (key === 'properties' && isSchema(value)) {
      result.properties = Object.fromEntries(
        Object.entries(value).map(([name, child]) => [
          name,
          isSchema(child) ? toGeminiSchema(child) : child,
        ]),
      );
    } else if (key === 'items' && isSchema(value)) {
      result.items = toGeminiSchema(value);
    } else if (key === 'anyOf' && Array.isArray(value)) {
      const options = value.filter(isSchema);
      const others = options.filter((option) => option.type !== 'null');
      const only = others[0];
      if (options.length === 2 && others.length === 1 && only && typeof only.type === 'string') {
        Object.assign(result, toGeminiSchema({ ...only, type: [only.type, 'null'] }));
      } else {
        result.anyOf = options.map(toGeminiSchema);
      }
    } else {
      result[key] = value;
    }
  }
  return result;
}

/** Gemini adapter (REST `generateContent`). The key travels in a header, never in the URL. */
export function createGeminiProvider(options: GeminiOptions): Required<AiProvider> {
  const doFetch = options.fetch ?? fetch;
  const model = options.model.replace(/^models\//, '');

  /** How much to think first. The models before Gemini 3 have no levels, and refuse a call that names one. */
  function thinkingOf(level: GenerateStructuredInput['thinking']) {
    return level && /^gemini-([3-9]|\d{2,})\b/.test(model)
      ? { thinkingConfig: { thinkingLevel: level } }
      : {};
  }

  /** One call to generateContent, tried again after a passing failure; its answer, read. */
  async function post(
    body: Record<string, unknown>,
    timeoutOverride?: number,
  ): Promise<z.infer<typeof geminiResponseSchema>> {
    const payload = await call(
      `models/${encodeURIComponent(model)}:generateContent`,
      body,
      timeoutOverride,
    );
    const parsed = geminiResponseSchema.safeParse(payload);
    if (!parsed.success) throw new AiProviderError('Réponse de Gemini illisible');
    return parsed.data;
  }

  /** One call to a method of Gemini, tried again after a passing failure; its answer, unread. */
  async function call(
    method: string,
    body: Record<string, unknown>,
    timeoutOverride?: number,
  ): Promise<unknown> {
    const url = `${GEMINI_API_BASE}/${method}`;
    const init: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': options.apiKey },
      body: JSON.stringify(body),
    };
    const timeoutMs = options.timeoutMs ?? timeoutOverride ?? TIMEOUT_MS;
    // Each attempt has its own deadline, reading the answer included.
    let signal: AbortSignal | undefined;
    const attempt = async () => {
      signal = AbortSignal.timeout(timeoutMs);
      return doFetch(url, { ...init, signal });
    };
    const late = () => new AiProviderError('Gemini n’a pas répondu à temps', 504);

    let response: Response;
    let payload: unknown;
    try {
      response = await attempt();
      for (const delay of options.retryDelays ?? RETRY_DELAYS) {
        if (!TRANSIENT_STATUSES.has(response.status)) break;
        await response.body?.cancel();
        await new Promise((resolve) => setTimeout(resolve, delay));
        response = await attempt();
      }
      if (response.status === 429) {
        throw new AiQuotaError(quotaPeriod(await response.json().catch(() => null)));
      }
      if (!response.ok) {
        const detail = await errorDetail(response, options.apiKey);
        throw new AiProviderError(
          `Gemini a répondu ${response.status}${detail ? ` : ${detail}` : ''}`,
          response.status,
        );
      }
      payload = await response.json();
    } catch (error) {
      if (isAbort(error) || signal?.aborted) throw late();
      throw error;
    }
    return payload;
  }

  function usageOf(data: z.infer<typeof geminiResponseSchema>): AiUsage {
    return {
      inputTokens: data.usageMetadata?.promptTokenCount ?? 0,
      outputTokens:
        (data.usageMetadata?.candidatesTokenCount ?? 0) +
        (data.usageMetadata?.thoughtsTokenCount ?? 0),
    };
  }

  function configOf(
    maxOutputTokens: number | undefined,
    generationConfig: Record<string, unknown>,
  ) {
    const config = { ...generationConfig, ...(maxOutputTokens ? { maxOutputTokens } : {}) };
    return Object.keys(config).length > 0 ? { generationConfig: config } : {};
  }

  async function generate(
    input: GenerateTextInput & { images?: AiImage[] },
    generationConfig: Record<string, unknown>,
  ): Promise<GenerateTextResult> {
    // The pictures first, then what to do with them: Gemini reads them better that way.
    const images = (input.images ?? []).map((image) => ({
      inlineData: { mimeType: image.mimeType, data: toBase64(image.data) },
    }));
    const data = await post({
      ...(input.system ? { systemInstruction: { parts: [{ text: input.system }] } } : {}),
      contents: [{ role: 'user', parts: [...images, { text: input.prompt }] }],
      ...configOf(input.maxOutputTokens, generationConfig),
    });
    return answerOf(data);
  }

  function answerOf(data: z.infer<typeof geminiResponseSchema>): GenerateTextResult {
    const candidate = data.candidates?.[0];
    const text = (candidate?.content?.parts ?? [])
      .filter((part) => !part.thought)
      .map((part) => part.text ?? '')
      .join('')
      .trim();
    if (!text) {
      const reason = candidate?.finishReason;
      throw new AiProviderError(`Réponse vide de Gemini${reason ? ` (${reason})` : ''}`);
    }
    return { text, model: data.modelVersion ?? model, usage: usageOf(data) };
  }

  function parseJson(result: GenerateTextResult): GenerateStructuredResult {
    let data: unknown;
    try {
      data = JSON.parse(result.text);
    } catch {
      throw new AiProviderError('Réponse JSON de Gemini illisible');
    }
    return { data, model: result.model, usage: result.usage };
  }

  /**
   * A call to the Files API, tried again after a passing failure; a refused one throws like a
   * call to generateContent.
   */
  async function send(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const late = () => new AiProviderError('Gemini n’a pas répondu à temps', 504);
    let response: Response;
    try {
      response = await doFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      for (const delay of options.retryDelays ?? RETRY_DELAYS) {
        if (!TRANSIENT_STATUSES.has(response.status)) break;
        await response.body?.cancel();
        await new Promise((resolve) => setTimeout(resolve, delay));
        response = await doFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      }
    } catch (error) {
      if (isAbort(error)) throw late();
      throw error;
    }
    if (response.status === 429) {
      throw new AiQuotaError(quotaPeriod(await response.json().catch(() => null)));
    }
    if (!response.ok) {
      const detail = await errorDetail(response, options.apiKey);
      throw new AiProviderError(
        `Gemini a répondu ${response.status}${detail ? ` : ${detail}` : ''}`,
        response.status,
      );
    }
    return response;
  }

  /** Sends the sound to the Files API (resumable upload, in one go), and waits until it is ready. */
  async function upload(audio: ArrayBuffer, mimeType: string) {
    const start = await send(
      GEMINI_UPLOAD_URL,
      {
        method: 'POST',
        headers: {
          'x-goog-api-key': options.apiKey,
          'X-Goog-Upload-Protocol': 'resumable',
          'X-Goog-Upload-Command': 'start',
          'X-Goog-Upload-Header-Content-Length': String(audio.byteLength),
          'X-Goog-Upload-Header-Content-Type': mimeType,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ file: { display_name: 'damdipedia-transcript' } }),
      },
      UPLOAD_TIMEOUT_MS,
    );
    const uploadUrl = start.headers.get('x-goog-upload-url');
    await start.body?.cancel();
    if (!uploadUrl) throw new AiProviderError('Envoi du son à Gemini refusé');

    const sent = await send(
      uploadUrl,
      {
        method: 'POST',
        headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' },
        body: audio,
      },
      UPLOAD_TIMEOUT_MS,
    );
    const parsed = z
      .object({ file: uploadedFileSchema })
      .safeParse(await sent.json().catch(() => null));
    if (!parsed.success) throw new AiProviderError('Envoi du son à Gemini illisible');
    let file = parsed.data.file;

    for (const wait of PROCESSING_WAITS) {
      if (file.state !== 'PROCESSING') break;
      await new Promise((resolve) => setTimeout(resolve, wait));
      const checked = await send(
        `${GEMINI_API_BASE}/${file.name}`,
        { headers: { 'x-goog-api-key': options.apiKey } },
        UPLOAD_TIMEOUT_MS,
      );
      const read = uploadedFileSchema.safeParse(await checked.json().catch(() => null));
      if (!read.success) throw new AiProviderError('Envoi du son à Gemini illisible');
      file = read.data;
    }
    if (file.state === 'PROCESSING' || file.state === 'FAILED') {
      throw new AiProviderError('Gemini n’a pas pu lire ce son');
    }
    return file;
  }

  /** The sound is deleted once heard; Gemini would keep it 48 hours. A failure only waits for that. */
  async function forget(name: string): Promise<void> {
    try {
      const response = await doFetch(`${GEMINI_API_BASE}/${name}`, {
        method: 'DELETE',
        headers: { 'x-goog-api-key': options.apiKey },
        signal: AbortSignal.timeout(10_000),
      });
      await response.body?.cancel();
    } catch {
      // Deleted by Gemini after 48 hours.
    }
  }

  return {
    generateText(input: GenerateTextInput): Promise<GenerateTextResult> {
      return generate(input, {});
    },

    async generateStructured(input: GenerateStructuredInput): Promise<GenerateStructuredResult> {
      const result = await generate(input, {
        responseMimeType: 'application/json',
        responseJsonSchema: toGeminiSchema(input.schema),
        ...thinkingOf(input.thinking),
      });
      return parseJson(result);
    },

    async embed(input: EmbedInput): Promise<EmbedResult> {
      const payload = await call(
        `models/${EMBEDDING_MODEL}:batchEmbedContents`,
        {
          requests: input.texts.map((text) => ({
            model: `models/${EMBEDDING_MODEL}`,
            content: { parts: [{ text }] },
            outputDimensionality: input.dimensions,
          })),
        },
        EMBED_TIMEOUT_MS,
      );
      const parsed = embeddingsSchema.safeParse(payload);
      if (
        !parsed.success ||
        parsed.data.embeddings.length !== input.texts.length ||
        parsed.data.embeddings.some((one) => one.values.length !== input.dimensions)
      ) {
        throw new AiProviderError('Réponse de Gemini illisible');
      }
      return {
        vectors: parsed.data.embeddings.map((one) => unit(one.values)),
        model: EMBEDDING_MODEL,
      };
    },

    async transcribe(input: TranscribeInput): Promise<GenerateStructuredResult> {
      const file = await upload(input.audio, input.mimeType);
      try {
        const data = await post(
          {
            ...(input.system ? { systemInstruction: { parts: [{ text: input.system }] } } : {}),
            contents: [
              {
                role: 'user',
                parts: [
                  { fileData: { mimeType: input.mimeType, fileUri: file.uri } },
                  { text: input.prompt },
                ],
              },
            ],
            ...configOf(input.maxOutputTokens, {
              responseMimeType: 'application/json',
              responseJsonSchema: toGeminiSchema(input.schema),
            }),
          },
          TRANSCRIBE_TIMEOUT_MS,
        );
        return parseJson(answerOf(data));
      } finally {
        await forget(file.name);
      }
    },

    async transcribeVideo(input: TranscribeVideoInput): Promise<GenerateStructuredResult> {
      const clip =
        input.startS !== undefined && input.endS !== undefined
          ? { videoMetadata: { startOffset: `${input.startS}s`, endOffset: `${input.endS}s` } }
          : {};
      const data = await post(
        {
          ...(input.system ? { systemInstruction: { parts: [{ text: input.system }] } } : {}),
          contents: [
            {
              role: 'user',
              parts: [{ fileData: { fileUri: input.url }, ...clip }, { text: input.prompt }],
            },
          ],
          ...configOf(input.maxOutputTokens, {
            responseMimeType: 'application/json',
            responseJsonSchema: toGeminiSchema(input.schema),
            // The words matter, not the picture: a few tokens per frame.
            mediaResolution: 'MEDIA_RESOLUTION_LOW',
            ...thinkingOf(input.thinking),
          }),
        },
        TRANSCRIBE_TIMEOUT_MS,
      );
      return parseJson(answerOf(data));
    },

    async chat(input: ChatInput): Promise<ChatResult> {
      const data = await post({
        ...(input.system ? { systemInstruction: { parts: [{ text: input.system }] } } : {}),
        contents: input.contents,
        tools: [
          {
            functionDeclarations: input.tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              parametersJsonSchema: toGeminiSchema(tool.parameters),
            })),
          },
        ],
        ...(input.toolMode === 'none'
          ? { toolConfig: { functionCallingConfig: { mode: 'NONE' } } }
          : {}),
        ...configOf(input.maxOutputTokens, {}),
      });
      const candidate = data.candidates?.[0];
      const parts = (candidate?.content?.parts ?? []) as ChatPart[];
      const calls = parts.flatMap((part) =>
        part.functionCall
          ? [{ name: part.functionCall.name, args: part.functionCall.args ?? {} }]
          : [],
      );
      const text = parts
        .filter((part) => !part.thought)
        .map((part) => part.text ?? '')
        .join('')
        .trim();
      if (calls.length === 0 && !text) {
        const reason = candidate?.finishReason;
        throw new AiProviderError(`Réponse vide de Gemini${reason ? ` (${reason})` : ''}`);
      }
      return { parts, text, calls, model: data.modelVersion ?? model, usage: usageOf(data) };
    },
  };
}
