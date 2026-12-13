/**
 * Single entry point for every AI call (spec 8.1). Providers are adapters behind this interface;
 * the model id always comes from configuration. `stream` and `transcribe` arrive with the steps
 * that need them.
 */
export interface AiProvider {
  generateText(input: GenerateTextInput): Promise<GenerateTextResult>;
  /**
   * An answer in JSON that follows `schema` (a JSON Schema). The provider constrains the output to
   * it; the caller still checks the answer, since values can be wrong even when the shape is right.
   */
  generateStructured(input: GenerateStructuredInput): Promise<GenerateStructuredResult>;
}

export interface GenerateTextInput {
  prompt: string;
  system?: string;
  maxOutputTokens?: number;
}

export interface GenerateTextResult {
  text: string;
  model: string;
  usage: AiUsage;
}

export interface GenerateStructuredInput extends GenerateTextInput {
  schema: Record<string, unknown>;
}

export interface GenerateStructuredResult {
  data: unknown;
  model: string;
  usage: AiUsage;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}
