import type { MemoryEvent, MemorySource } from '@damdipedia/shared';
import { citedRefs } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { createGeminiProvider } from '../../src/ai/gemini';
import { askMemory } from '../../src/memory/ask';
import {
  DECEMBER_DAYS,
  fakeRepos,
  fakeStore,
  GOALS,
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
// and the answer). Then « Raconte-moi mon mois de décembre », read from its days (step 14 lot 2),
// and « Où en sont mes objectifs de 2027 ? » (step 15): two calls each when all goes well.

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
    const cited = citedRefs(answer.text).map((ref) => {
      const source = sources.get(ref);
      return source?.kind === 'day' ? source.day : source?.entry_id;
    });
    expect(cited).toContain(IDS.katakana);
  }, 400_000);

  it('tells a month from its days, citing them', async ({ skip }) => {
    const store = fakeStore({ days: DECEMBER_DAYS });
    const ai = createGeminiProvider({ apiKey, model });
    const events: MemoryEvent[] = [];
    await real(
      () =>
        askMemory(
          { ai, store, model, repos: fakeRepos() },
          {
            question: 'Raconte-moi mon mois de décembre',
            mode: 'base',
            day_sources: true,
            now: '2026-12-31T18:42:00+01:00',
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

    expect(store.readDays).toHaveBeenCalledWith('2026-12-01', '2026-12-31', { texts: true });
    const answer = events.at(-1);
    if (answer?.type !== 'answer') throw new Error('No answer');
    expect(answer.text).toContain('Wonderwall');
    expect(citedRefs(answer.text).length).toBeGreaterThanOrEqual(1);
  }, 400_000);

  it('tells the goals of a year, and only those, with no word of a delay', async ({ skip }) => {
    const store = fakeStore({
      goals: GOALS,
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
        // « Lire un menu au restaurant » is served by the katakana.
        links: [{ from_id: GOALS[3]?.id ?? '', to_id: IDS.katakana, kind: 'related_to' }],
      },
    });
    const ai = createGeminiProvider({ apiKey, model });
    const events: MemoryEvent[] = [];
    await real(
      () =>
        askMemory(
          { ai, store, model, repos: fakeRepos() },
          {
            question: 'Où en sont mes objectifs de 2027 ?',
            mode: 'base',
            now: '2027-10-04T18:42:00+02:00',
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

    const answer = events.at(-1);
    if (answer?.type !== 'answer') throw new Error('No answer');
    const told = answer.text.toLowerCase();
    expect(told).toContain('menu');
    expect(told).toContain('permis');
    // Given up in 2026: not one of this year.
    expect(told).not.toContain('six livres');
    expect(told).not.toMatch(/en retard|il ne te reste que|dépêche/);
    expect(citedRefs(answer.text).length).toBeGreaterThanOrEqual(1);
  }, 400_000);
});
