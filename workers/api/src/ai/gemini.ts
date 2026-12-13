import type { AiProvider, GenerateTextInput, GenerateTextResult } from '@damdipedia/shared';
import { z } from 'zod';
import { AiProviderError, AiQuotaError } from './errors';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

const geminiResponseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z
              .array(z.object({ text: z.string().optional(), thought: z.boolean().optional() }))
              .optional(),
          })
          .optional(),
      }),
    )
    .optional(),
  usageMetadata: z
    .object({
      promptTokenCount: z.number().optional(),
      candidatesTokenCount: z.number().optional(),
    })
    .optional(),
  modelVersion: z.string().optional(),
});

export interface GeminiOptions {
  apiKey: string;
  model: string;
  fetch?: typeof fetch;
}

/** Gemini adapter (REST `generateContent`). The key travels in a header, never in the URL. */
export function createGeminiProvider(options: GeminiOptions): AiProvider {
  const doFetch = options.fetch ?? fetch;
  const model = options.model.replace(/^models\//, '');

  return {
    async generateText(input: GenerateTextInput): Promise<GenerateTextResult> {
      const body = {
        ...(input.system ? { systemInstruction: { parts: [{ text: input.system }] } } : {}),
        contents: [{ role: 'user', parts: [{ text: input.prompt }] }],
        ...(input.maxOutputTokens
          ? { generationConfig: { maxOutputTokens: input.maxOutputTokens } }
          : {}),
      };

      const response = await doFetch(
        `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': options.apiKey },
          body: JSON.stringify(body),
        },
      );

      if (response.status === 429) throw new AiQuotaError();
      if (!response.ok) {
        throw new AiProviderError(`Gemini a répondu ${response.status}`, response.status);
      }

      const parsed = geminiResponseSchema.safeParse(await response.json());
      if (!parsed.success) throw new AiProviderError('Réponse de Gemini illisible');
      const data = parsed.data;

      const text = (data.candidates?.[0]?.content?.parts ?? [])
        .filter((part) => !part.thought)
        .map((part) => part.text ?? '')
        .join('')
        .trim();
      if (!text) throw new AiProviderError('Réponse vide de Gemini');

      return {
        text,
        model: data.modelVersion ?? model,
        usage: {
          inputTokens: data.usageMetadata?.promptTokenCount ?? 0,
          outputTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
        },
      };
    },
  };
}
