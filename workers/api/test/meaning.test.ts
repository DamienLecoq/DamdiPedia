import {
  EMBEDDING_MODEL,
  type AiProvider,
  type EmbedInput,
  type MeaningHit,
} from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { AiQuotaError } from '../src/ai/errors';
import type { EntryToEmbed, SearchHit } from '../src/librarian/store';
import { mixResults, refreshPrints, searchByMeaning } from '../src/search/meaning';
import { fakeStore } from './fixtures';

/** An AI that only makes prints: [the length of the text, 0]. */
function printer(fail?: Error) {
  const embed = vi.fn((input: EmbedInput) =>
    fail
      ? Promise.reject(fail)
      : Promise.resolve({
          vectors: input.texts.map((text) => [text.length, 0]),
          model: EMBEDDING_MODEL,
        }),
  );
  const ai: AiProvider = {
    generateText: () => Promise.reject(new Error('no text')),
    generateStructured: () => Promise.reject(new Error('no answer')),
    embed,
  };
  return { ai, embed };
}

function stale(count: number): EntryToEmbed[] {
  return Array.from({ length: count }, (_, index) => ({
    entry_id: `entry-${index + 1}`,
    title: index === 0 ? '' : `Fiche ${index + 1}`,
    body: `Notion\nTexte ${index + 1}`,
    text_hash: `hash-${index + 1}`,
  }));
}

function close(id: string, similarity: number): MeaningHit {
  return {
    entry_id: id,
    type_id: 'type-notion',
    title: `Fiche ${id}`,
    fields: {},
    space_ids: [],
    excerpt: 'Le début…',
    similarity,
  };
}

function byWords(id: string): SearchHit {
  return {
    entry_id: id,
    type_id: 'type-notion',
    title: `Fiche ${id}`,
    fields: {},
    space_ids: [],
    excerpt: 'les \uE000mots\uE001 trouvés',
    file_id: null,
    file_name: null,
    page: null,
  };
}

describe('the meaning prints of the entries', () => {
  it('makes the missing prints by batches of 16, three at most, written for the model', async () => {
    const entries = stale(60);
    const store = fakeStore();
    // The base gives the next ones as the prints are kept.
    let kept = 0;
    store.entriesToEmbed.mockImplementation((_model: string, limit: number) =>
      Promise.resolve(entries.slice(kept, kept + limit)),
    );
    store.saveEmbeddings.mockImplementation((_model, prints) => {
      kept += prints.length;
      return Promise.resolve();
    });
    const { ai, embed } = printer();

    expect(await refreshPrints({ ai, store })).toBe(48);
    expect(embed).toHaveBeenCalledTimes(3);
    expect(embed.mock.calls[0]?.[0].texts.slice(0, 2)).toEqual([
      'title: none | text: Notion\nTexte 1',
      'title: Fiche 2 | text: Notion\nTexte 2',
    ]);
    expect(embed.mock.calls[0]?.[0].dimensions).toBe(768);
    expect(store.entriesToEmbed).toHaveBeenCalledWith('gemini-embedding-2', 16);
    expect(store.saveEmbeddings.mock.calls[0]?.[1][1]).toEqual({
      entry_id: 'entry-2',
      text_hash: 'hash-2',
      vector: ['title: Fiche 2 | text: Notion\nTexte 2'.length, 0],
    });
    expect(store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'search', model: 'gemini-embedding-2', ok: true }),
    );
  });

  it('stops when everything is up to date', async () => {
    const store = fakeStore({ toEmbed: stale(3) });
    const { ai, embed } = printer();
    expect(await refreshPrints({ ai, store })).toBe(3);
    expect(embed).toHaveBeenCalledTimes(1);
    expect(await refreshPrints({ ai, store: fakeStore() })).toBe(0);
  });
});

describe('the search by meaning', () => {
  it('reads the question as a search, and keeps the entries close enough', async () => {
    const store = fakeStore({ meaning: [close('a', 0.82), close('b', 0.61), close('c', 0.4)] });
    const { ai, embed } = printer();
    const options = { spaceId: 'space-ue5', typeId: null, limit: 8 };

    const hits = await searchByMeaning({ ai, store }, '  régler la caméra  ', options);

    expect(hits.map((hit) => hit.entry_id)).toEqual(['a', 'b']);
    expect(embed).toHaveBeenCalledWith({
      texts: ['task: search result | query: régler la caméra'],
      dimensions: 768,
    });
    const asked = 'task: search result | query: régler la caméra'.length;
    expect(store.searchMeaning).toHaveBeenCalledWith([asked, 0], 'gemini-embedding-2', options);
  });

  it('goes on with the prints there are when they cannot be refreshed', async () => {
    const store = fakeStore({ toEmbed: stale(2), meaning: [close('a', 0.9)] });
    store.saveEmbeddings.mockRejectedValue(new Error('base down'));
    const { ai } = printer();
    const hits = await searchByMeaning({ ai, store }, 'caméra', {
      spaceId: null,
      typeId: null,
      limit: 8,
    });
    expect(hits.map((hit) => hit.entry_id)).toEqual(['a']);
  });

  it('finds nothing without Gemini, and says so in the use of the day', async () => {
    const store = fakeStore({ meaning: [close('a', 0.9)] });
    const { ai } = printer(new AiQuotaError('day'));
    const options = { spaceId: null, typeId: null, limit: 8 };
    expect(await searchByMeaning({ ai, store }, 'caméra', options)).toEqual([]);
    expect(store.searchMeaning).not.toHaveBeenCalled();
    expect(store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'search', ok: false }),
    );

    const words: AiProvider = {
      generateText: () => Promise.reject(new Error('no text')),
      generateStructured: () => Promise.reject(new Error('no answer')),
    };
    expect(await searchByMeaning({ ai: words, store }, 'caméra', options)).toEqual([]);
  });
});

describe('mixing the two searches', () => {
  it('puts first what both found, then each by its rank, words first when even', () => {
    const mixed = mixResults(
      [byWords('w1'), byWords('both'), byWords('w2')],
      [close('m1', 0.9), close('both', 0.8)],
      10,
    );
    expect(mixed.map((hit) => hit.entry_id)).toEqual(['both', 'w1', 'm1', 'w2']);
    // What the words found keeps its excerpt; what the meaning found gives its beginning.
    expect(mixed[0]?.excerpt).toBe('les \uE000mots\uE001 trouvés');
    expect(mixed[2]).toMatchObject({ excerpt: 'Le début…', file_id: null, page: null });
    expect(mixResults([byWords('w1')], [close('m1', 0.9)], 1).map((hit) => hit.entry_id)).toEqual([
      'w1',
    ]);
  });
});
