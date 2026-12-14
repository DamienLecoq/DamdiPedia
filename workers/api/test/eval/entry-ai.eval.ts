import { docToText, type ProposalInput } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { AiQuotaError, isTransientAiError } from '../../src/ai/errors';
import { createGeminiProvider } from '../../src/ai/gemini';
import { enrichEntry } from '../../src/entry/enrich';
import { rewriteEntry } from '../../src/entry/rewrite';
import {
  fakeStore,
  IDS,
  KANA,
  NOW,
  WONDERWALL,
  WONDERWALL_ENTRY,
  WONDERWALL_SESSION,
} from '../fixtures';

// Regression tests of Étoffer (spec 6.5) and of "Réécrire proprement" (spec P6) on the real
// Gemini. Run by `npm run eval:entry` with GEMINI_API_KEY and GEMINI_MODEL set; skipped without
// them. Two calls on the free quota.
const apiKey = import.meta.env.GEMINI_API_KEY ?? '';
const model = import.meta.env.GEMINI_MODEL ?? '';

const OTHER_SONG = {
  ...KANA,
  id: '00000000-0000-4000-8000-0000000000c3',
  type_id: IDS.morceau,
  title: 'Don’t Look Back in Anger',
  fields: { statut: 'a_apprendre' },
  space_ids: [IDS.guitare],
};

async function run<T>(call: () => Promise<T>, skip: () => never, what: string): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof AiQuotaError) {
      console.warn(`::notice::Quota Gemini atteint : évaluation ${what} sautée.`);
      skip();
    }
    if (isTransientAiError(error)) {
      console.warn(`::notice::Gemini surchargé : évaluation ${what} sautée.`);
      skip();
    }
    throw error;
  }
}

describe.skipIf(apiKey === '' || model === '')('Étoffer and rewriting, real Gemini', () => {
  it('fills the empty fields the base gives, and nothing else', async ({ skip }) => {
    const store = fakeStore({
      entry: WONDERWALL_ENTRY,
      links: [WONDERWALL_SESSION],
      entries: [WONDERWALL, OTHER_SONG],
    });
    const ai = createGeminiProvider({ apiKey, model });
    await run(
      () =>
        enrichEntry(
          { ai, store, model, newId: () => crypto.randomUUID() },
          { entry_id: IDS.wonderwall, now: NOW },
        ),
      skip,
      'd’Étoffer',
    );
    const proposals = store.storeEntryProposals.mock.calls[0]?.[2] ?? [];
    console.log(JSON.stringify(proposals, null, 2));

    const filled = Object.assign(
      {},
      ...proposals
        .filter(
          (proposal): proposal is Extract<ProposalInput, { op: 'update_entry' }> =>
            proposal.op === 'update_entry',
        )
        .map((proposal) => proposal.payload.fields),
    ) as Record<string, unknown>;
    // The notes give the capo, the session the tempo; nothing says how it is strummed.
    expect(filled).toEqual({ capo: 2, bpm: 87 });
  });

  it('rewrites raw notes without losing what they say', async ({ skip }) => {
    const notes =
      'cours 3 java\nles types primitif : int (32 bits) long (64bits) attention a l overflow ' +
      'quand on depasse 2147483647\nboolean ca prend true ou false pas 0 ou 1 comme en c\n' +
      'a revoir : les cast implicites';
    const store = fakeStore({
      entry: {
        ...WONDERWALL_ENTRY,
        title: 'Cours 3',
        type_name: 'Leçon',
        content: {
          type: 'doc',
          content: notes
            .split('\n')
            .map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
        },
        content_text: notes,
      },
    });
    const ai = createGeminiProvider({ apiKey, model });
    await run(
      () =>
        rewriteEntry(
          { ai, store, model, newId: () => crypto.randomUUID() },
          { entry_id: IDS.wonderwall, now: NOW },
        ),
      skip,
      'de la réécriture',
    );
    const proposal = store.storeEntryProposals.mock.calls[0]?.[2]?.[0];
    expect(proposal?.op).toBe('rewrite_entry');
    if (proposal?.op !== 'rewrite_entry') return;
    const text = docToText(proposal.payload.content);
    console.log(text);
    for (const kept of ['2147483647', '32', '64', 'boolean', 'cast']) {
      expect(text).toContain(kept);
    }
    expect(text).toMatch(/primitifs/);
    expect(text).toMatch(/overflow|dépassement/i);
  });
});
