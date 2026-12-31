/**
 * Single entry point for every AI call (spec 8.1). Providers are adapters behind this interface;
 * the model id always comes from configuration. `stream` arrives with the step that needs it.
 */
export interface AiProvider {
  generateText(input: GenerateTextInput): Promise<GenerateTextResult>;
  /**
   * An answer in JSON that follows `schema` (a JSON Schema). The provider constrains the output to
   * it; the caller still checks the answer, since values can be wrong even when the shape is right.
   */
  generateStructured(input: GenerateStructuredInput): Promise<GenerateStructuredResult>;
  /** One turn of a conversation where the AI may call tools (spec 8.6). */
  chat?(input: ChatInput): Promise<ChatResult>;
  /**
   * An answer in JSON about a piece of sound (spec 8.8): its transcript. The sound is sent as it
   * is, in a format the provider plays (AAC with ADTS headers, MP3).
   */
  transcribe?(input: TranscribeInput): Promise<GenerateStructuredResult>;
  /**
   * The same about a stretch of a public YouTube video, which the provider watches from its link
   * (lot added to step 4: transcripts of YouTube lessons).
   */
  transcribeVideo?(input: TranscribeVideoInput): Promise<GenerateStructuredResult>;
  /**
   * The meaning prints (embeddings) of texts, one per text, in the same order (step 11). Each
   * print has `dimensions` numbers and a length of 1: two prints compare by their dot product.
   */
  embed?(input: EmbedInput): Promise<EmbedResult>;
}

export interface EmbedInput {
  /** Already written for the task (see `meaningDocument` and `meaningQuery`). */
  texts: string[];
  dimensions: number;
}

export interface EmbedResult {
  vectors: number[][];
  model: string;
}

export interface TranscribeVideoInput extends GenerateStructuredInput {
  /** https://www.youtube.com/watch?v=… */
  url: string;
  /** The stretch to watch, in seconds from the start of the video; the whole video without it. */
  startS?: number;
  endS?: number;
}

export interface TranscribeInput extends GenerateStructuredInput {
  audio: ArrayBuffer;
  mimeType: string;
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
  /** Pictures the AI reads before the prompt (spec 8.10: photos of answers written on paper). */
  images?: AiImage[];
  /**
   * How much the AI thinks before it answers, where a wrong answer costs more than a second or
   * two. Without it, the least the model does by itself.
   */
  thinking?: 'low' | 'medium' | 'high';
}

/** A picture sent as it is: JPEG, PNG or WebP. */
export interface AiImage {
  mimeType: string;
  data: ArrayBuffer;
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

// A conversation with tools (function calling), for the Memory (spec 8.6) -------------------------

/**
 * One part of a turn, as the provider gives it: kept whole when it goes back, since some carry
 * what the provider needs to read its own call again (Gemini's thought signatures).
 */
export interface ChatPart {
  text?: string;
  thought?: boolean;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
  [key: string]: unknown;
}

export interface ChatTurn {
  role: 'user' | 'model';
  parts: ChatPart[];
}

/** A tool the AI may call: its name, what it does, and its arguments as a JSON Schema. */
export interface ToolDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ChatInput {
  system?: string;
  contents: ChatTurn[];
  tools: ToolDeclaration[];
  /** 'none' forbids calling a tool: the model has to answer in text. Default 'auto'. */
  toolMode?: 'auto' | 'none';
  maxOutputTokens?: number;
}

export interface ChatResult {
  /** The model's turn, to send back as it is. */
  parts: ChatPart[];
  /** Its text, thoughts left out; empty when it only calls tools. */
  text: string;
  calls: Array<{ name: string; args: Record<string, unknown> }>;
  model: string;
  usage: AiUsage;
}
