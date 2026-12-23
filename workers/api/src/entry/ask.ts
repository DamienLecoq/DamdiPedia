import type { AiImage, AiProvider, GenerateStructuredResult } from '@damdipedia/shared';
import type { LibrarianStore } from '../librarian/store';
import { logUsage } from '../usage';

/** What the AI does on one entry: Étoffer (spec 6.5) and "Réécrire proprement" (spec P6). */

export type EntryAiErrorCode =
  | 'not_found'
  | 'not_enrichable'
  | 'not_rewritable'
  | 'bad_answer'
  /** The pages of a document hold no exercise (step 5 lot 4). */
  | 'no_exercises';

export class EntryAiError extends Error {
  readonly code: EntryAiErrorCode;

  constructor(code: EntryAiErrorCode) {
    super(code);
    this.name = 'EntryAiError';
    this.code = code;
  }
}

export interface EntryAiDeps {
  ai: AiProvider;
  store: LibrarianStore;
  /** The configured model, logged when the call fails before answering. */
  model: string;
  newId: () => string;
}

/** One call to the AI, logged in ai_usage; `read` turns the answer into what is kept, or throws. */
export async function askAi<T>(
  deps: EntryAiDeps,
  feature: string,
  input: {
    system: string;
    prompt: string;
    schema: Record<string, unknown>;
    images?: AiImage[];
  },
  read: (data: unknown) => T,
): Promise<T> {
  let result: GenerateStructuredResult;
  try {
    result = await deps.ai.generateStructured(input);
  } catch (error) {
    await logUsage(deps.store, {
      feature,
      model: deps.model,
      inputTokens: 0,
      outputTokens: 0,
      ok: false,
    });
    throw error;
  }
  let answer: { value: T } | null;
  try {
    answer = { value: read(result.data) };
  } catch {
    answer = null;
  }
  await logUsage(deps.store, {
    feature,
    model: result.model,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    ok: answer !== null,
  });
  if (answer === null) throw new EntryAiError('bad_answer');
  return answer.value;
}

export function shorten(text: string, length: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
}
