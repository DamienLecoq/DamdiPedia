import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  meaningDocument,
  meaningQuery,
  type AiProvider,
  type EmbedResult,
  type MeaningHit,
} from '@damdipedia/shared';
import type { LibrarianStore, SearchHit } from '../librarian/store';
import { logUsage } from '../usage';

// Step 11: the entries found by their meaning. Each entry has a meaning print (an embedding)
// kept in the base; a search makes the print of what is searched and asks the base for the
// closest entries. The prints of the entries changed since the last search are made first.

export interface MeaningDeps {
  ai: AiProvider;
  store: LibrarianStore;
}

export interface MeaningOptions {
  spaceId: string | null;
  typeId: string | null;
  limit: number;
}

/** Entries read again in one call to Gemini, and calls at most before a search. */
const PRINT_BATCH = 16;
const PRINT_BATCHES = 3;

/**
 * How close an entry must be to be given (1: the same meaning). Below, it is usually about
 * something else: set by the evaluation on the real model (`test/eval/meaning.eval.ts`).
 */
export const MIN_SIMILARITY = 0.6;

/** Ranks of the two searches weigh 1 / (RANK_OFFSET + rank): reciprocal rank fusion. */
const RANK_OFFSET = 60;

async function embed(deps: MeaningDeps, texts: string[]): Promise<EmbedResult> {
  if (!deps.ai.embed) throw new Error('No meaning prints with this provider');
  try {
    const result = await deps.ai.embed({ texts, dimensions: EMBEDDING_DIMENSIONS });
    await logUsage(deps.store, {
      feature: 'search',
      model: result.model,
      inputTokens: 0,
      outputTokens: 0,
      ok: true,
    });
    return result;
  } catch (error) {
    await logUsage(deps.store, {
      feature: 'search',
      model: EMBEDDING_MODEL,
      inputTokens: 0,
      outputTokens: 0,
      ok: false,
    });
    throw error;
  }
}

/**
 * Makes the prints of the entries that have none or whose text changed, the latest changed
 * first, a few batches at most: the rest waits for the next search. How many were made.
 */
export async function refreshPrints(deps: MeaningDeps): Promise<number> {
  let made = 0;
  for (let batch = 0; batch < PRINT_BATCHES; batch += 1) {
    const stale = await deps.store.entriesToEmbed(EMBEDDING_MODEL, PRINT_BATCH);
    if (stale.length === 0) break;
    const { vectors } = await embed(
      deps,
      stale.map((entry) => meaningDocument(entry.title, entry.body)),
    );
    await deps.store.saveEmbeddings(
      EMBEDDING_MODEL,
      stale.flatMap((entry, index) => {
        const vector = vectors[index];
        return vector ? [{ entry_id: entry.entry_id, text_hash: entry.text_hash, vector }] : [];
      }),
    );
    made += stale.length;
    if (stale.length < PRINT_BATCH) break;
  }
  return made;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The entries close in meaning to what is searched, closest first. Without Gemini (no prints,
 * quota, failure), none: the search by words goes on alone.
 */
export async function searchByMeaning(
  deps: MeaningDeps,
  query: string,
  options: MeaningOptions,
): Promise<MeaningHit[]> {
  if (!deps.ai.embed || query.trim() === '') return [];
  try {
    const [, asked] = await Promise.all([
      // The entries changed since are read again while the question is: they are found too.
      refreshPrints(deps).catch((error: unknown) => {
        console.error('Meaning prints not refreshed', message(error));
      }),
      embed(deps, [meaningQuery(query.trim())]),
    ]);
    const [vector] = asked.vectors;
    if (!vector) return [];
    const hits = await deps.store.searchMeaning(vector, asked.model, options);
    return hits.filter((hit) => hit.similarity >= MIN_SIMILARITY);
  } catch (error) {
    console.error('Meaning search failed', message(error));
    return [];
  }
}

/** An entry found by its meaning, as the search by words gives one. */
export function meaningAsHit(hit: MeaningHit): SearchHit {
  return {
    entry_id: hit.entry_id,
    type_id: hit.type_id,
    title: hit.title,
    fields: hit.fields,
    space_ids: hit.space_ids,
    excerpt: hit.excerpt,
    file_id: null,
    file_name: null,
    page: null,
  };
}

/**
 * The entries of both searches in one list: an entry found by both comes first, then those
 * found by one, by their rank in it (reciprocal rank fusion); by words first when even.
 */
export function mixResults(
  byWords: readonly SearchHit[],
  byMeaning: readonly MeaningHit[],
  limit: number,
): SearchHit[] {
  const mixed = new Map<string, { hit: SearchHit; score: number; order: number }>();
  byWords.forEach((hit, index) => {
    if (mixed.has(hit.entry_id)) return;
    mixed.set(hit.entry_id, { hit, score: 1 / (RANK_OFFSET + index + 1), order: index });
  });
  byMeaning.forEach((hit, index) => {
    const score = 1 / (RANK_OFFSET + index + 1);
    const known = mixed.get(hit.entry_id);
    if (known) known.score += score;
    else mixed.set(hit.entry_id, { hit: meaningAsHit(hit), score, order: byWords.length + index });
  });
  return [...mixed.values()]
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map((one) => one.hit);
}
