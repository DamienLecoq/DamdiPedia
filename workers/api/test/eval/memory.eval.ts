import type { MemoryEvent, MemorySource } from '@damdipedia/shared';
import { citedRefs } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { createGeminiProvider } from '../../src/ai/gemini';
import { askMemory } from '../../src/memory/ask';
import {
  fakeRepos,
  fakeStore,
  IDS,
  KATAKANA_ENTRY,
  KATAKANA_HIT,
  KATAKANA_ITEMS,
  NOW,
} from '../fixtures';
import { apiKey, model, noGemini, real } from './real';

// Regression test of the Memory's prompt and tools (step 4 lot 1): « Qu’est-ce que je n’ai pas
// encore vu en katakana ? » on a base where the skill Katakana has « présentation » checked and
// « règles de katakanisation » not, asked of the real Gemini. Run by `npm run eval:memory`; skipped
// without GEMINI_API_KEY and GEMINI_MODEL. Up to seven calls on the free quota (one per tool used,
// and the answer).

describe.skipIf(noGemini)('Memory, a question on the base, real Gemini', () => {
  it('reads the skill and answers with what is left to see, citing it', async ({ skip }) => {
    const store = fakeStore({
      entry: KATAKANA_ENTRY,
      hits: [KATAKANA_HIT],
      skillItems: { [IDS.katakana]: KATAKANA_ITEMS },
      tree: {
        skills: [
          {
            id: IDS.katakana,
            title: 'Katakana',
            level: 2,
            space_ids: [IDS.japonais],
            items: KATAKANA_ITEMS.map(({ label, done }, index) => ({
              id: `item-${index}`,
              label,
              done,
            })),
          },
        ],
        links: [],
      },
    });
    const ai = createGeminiProvider({ apiKey, model });
    const events: MemoryEvent[] = [];
    await real(
      () =>
        askMemory(
          { ai, store, model, repos: fakeRepos() },
          {
            question: 'Qu’est-ce que je n’ai pas encore vu en katakana ?',
            mode: 'base',
            now: NOW,
          },
          (event) => {
            events.push(event);
            return Promise.resolve();
          },
        ),
      skip,
      'de la Mémoire',
    );
    console.log(JSON.stringify(events, null, 2));

    const steps = events.filter((event) => event.type === 'step');
    expect(steps.length).toBeGreaterThanOrEqual(1);
    const answer = events.at(-1);
    if (answer?.type !== 'answer') throw new Error('No answer');
    expect(answer.text.toLowerCase()).toContain('katakanisation');
    // The Katakana skill is cited.
    const sources = new Map<string, MemorySource>();
    for (const event of events)
      if (event.type === 'source') sources.set(event.source.ref, event.source);
    const cited = citedRefs(answer.text).map((ref) => sources.get(ref)?.entry_id);
    expect(cited).toContain(IDS.katakana);
  }, 400_000);
});
