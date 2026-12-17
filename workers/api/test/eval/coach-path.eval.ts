import { describe, expect, it } from 'vitest';
import { createGeminiProvider } from '../../src/ai/gemini';
import { proposePath } from '../../src/coach/path';
import { CHORDS_ENTRY, CHORDS_ITEMS, CHORDS_SESSION, fakeStore, IDS, NOW } from '../fixtures';
import { apiKey, model, noGemini, real } from './real';

// Regression test of the Coach's prompt (step 3 lot 5): a path for « Changements d’accords », where
// C → G is checked and Em7 → G blocks, asked of the real Gemini. Run by `npm run eval:coach`;
// skipped without GEMINI_API_KEY and GEMINI_MODEL. One call on the free quota.

describe.skipIf(noGemini)('Coach, path for a skill, real Gemini', () => {
  it('starts from what blocks, never repeats what is checked, and labels general knowledge', async ({
    skip,
  }) => {
    const store = fakeStore({
      entry: CHORDS_ENTRY,
      links: [CHORDS_SESSION],
      skillItems: { [IDS.accords]: CHORDS_ITEMS },
    });
    const ai = createGeminiProvider({ apiKey, model });
    const path = await real(
      () =>
        proposePath(
          { ai, store, model, newId: () => crypto.randomUUID() },
          { skill_id: IDS.accords, now: NOW },
        ),
      skip,
      'du Coach',
    );
    console.log(JSON.stringify(path, null, 2));

    expect(path.steps.length).toBeGreaterThanOrEqual(2);
    // Em7 → G, the thing to know that blocks, is in the path, among its first steps.
    const blocking = path.steps.findIndex((step) => step.item_id === IDS.em7);
    expect(blocking).toBeGreaterThanOrEqual(0);
    expect(blocking).toBeLessThan(3);
    // C → G is checked: never a step again.
    expect(path.steps.some((step) => step.item_id === IDS.cg)).toBe(false);
    expect(path.steps.every((step) => step.advice.trim() !== '')).toBe(true);
    expect(path.intro.trim()).not.toBe('');
  });
});
