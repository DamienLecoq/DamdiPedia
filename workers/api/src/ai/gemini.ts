import type {
  AiProvider,
  AiUsage,
  ChatInput,
  ChatPart,
  ChatResult,
  GenerateStructuredInput,
  GenerateStructuredResult,
  GenerateTextInput,
  GenerateTextResult,
} from '@damdipedia/shared';
import { z } from 'zod';
import { AiProviderError, AiQuotaError, TRANSIENT_STATUSES, type QuotaPeriod } from './errors';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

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

  /** One call to generateContent, tried again after a passing failure; its answer, read. */
  async function post(
    body: Record<string, unknown>,
  ): Promise<z.infer<typeof geminiResponseSchema>> {
    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`;
    const init: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': options.apiKey },
      body: JSON.stringify(body),
    };
    const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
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

    const parsed = geminiResponseSchema.safeParse(payload);
    if (!parsed.success) throw new AiProviderError('Réponse de Gemini illisible');
    return parsed.data;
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
    input: GenerateTextInput,
    generationConfig: Record<string, unknown>,
  ): Promise<GenerateTextResult> {
    const data = await post({
      ...(input.system ? { systemInstruction: { parts: [{ text: input.system }] } } : {}),
      contents: [{ role: 'user', parts: [{ text: input.prompt }] }],
      ...configOf(input.maxOutputTokens, generationConfig),
    });
    const candidate = data.candidates?.[0];

    const text = (candidate?.content?.parts ?? [])
      .filter((part) => !part.thought)
      .map((part) => part.text ?? '')
      .join('')
      .trim();
    const usage = usageOf(data);
    if (!text) {
      const reason = candidate?.finishReason;
      throw new AiProviderError(`Réponse vide de Gemini${reason ? ` (${reason})` : ''}`);
    }

    return { text, model: data.modelVersion ?? model, usage };
  }

  return {
    generateText(input: GenerateTextInput): Promise<GenerateTextResult> {
      return generate(input, {});
    },

    async generateStructured(input: GenerateStructuredInput): Promise<GenerateStructuredResult> {
      const result = await generate(input, {
        responseMimeType: 'application/json',
        responseJsonSchema: toGeminiSchema(input.schema),
      });
      let data: unknown;
      try {
        data = JSON.parse(result.text);
      } catch {
        throw new AiProviderError('Réponse JSON de Gemini illisible');
      }
      return { data, model: result.model, usage: result.usage };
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
