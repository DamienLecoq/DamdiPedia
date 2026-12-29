import { z } from 'zod';

// Step 11: the entries found by their meaning ---------------------------------------------------

/** The model that makes the meaning prints: free, it reads up to 8192 tokens of text. */
export const EMBEDDING_MODEL = 'gemini-embedding-2';

/** The numbers of a print, as the base keeps them (`entry_embeddings.embedding`). */
export const EMBEDDING_DIMENSIONS = 768;

/**
 * An entry as its print is made from it. The model has no task setting: the task is written in
 * the text, the same way for every document and every question.
 */
export function meaningDocument(title: string, body: string): string {
  return `title: ${title.trim() || 'none'} | text: ${body}`;
}

/** A question, as its print is made to find the entries that answer it. */
export function meaningQuery(query: string): string {
  return `task: search result | query: ${query}`;
}

export const meaningSearchRequestSchema = z.object({
  query: z.string().trim().min(1).max(200),
  space_id: z.uuid().optional(),
  type_id: z.uuid().optional(),
  limit: z.number().int().min(1).max(20).optional(),
});
export type MeaningSearchRequest = z.infer<typeof meaningSearchRequestSchema>;

/** An entry close in meaning to what was searched; `similarity` from 0 to 1. */
export const meaningHitSchema = z.object({
  entry_id: z.string(),
  type_id: z.string(),
  title: z.string(),
  fields: z.record(z.string(), z.unknown()),
  space_ids: z.array(z.string()),
  excerpt: z.string(),
  similarity: z.number(),
});
export type MeaningHit = z.infer<typeof meaningHitSchema>;

export const meaningSearchResponseSchema = z.object({ results: z.array(meaningHitSchema) });
export type MeaningSearchResponse = z.infer<typeof meaningSearchResponseSchema>;
