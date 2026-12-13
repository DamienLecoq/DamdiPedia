/**
 * Single entry point for every AI call (spec 8.1). Providers are adapters behind this interface;
 * the model id always comes from configuration. `generateStructured`, `stream` and `transcribe`
 * arrive with the steps that need them.
 */
export interface AiProvider {
  generateText(input: GenerateTextInput): Promise<GenerateTextResult>;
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

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}
