import { normalizeWords, type ProposalInput } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { AiQuotaError, isTransientAiError } from '../../src/ai/errors';
import { createGeminiProvider } from '../../src/ai/gemini';
import { fileCaptureWithAi } from '../../src/librarian/file';
import { fakeStore, IDS, NOW } from '../fixtures';

// Regression test of the Librarian's prompt (spec 8.5, step 5): the reference capture A1, told to
// the real Gemini, must give the expected proposals. Run by `npm run eval:librarian` with
// GEMINI_API_KEY and GEMINI_MODEL set; skipped without them. Each run is one call on the free
// quota.
const apiKey = import.meta.env.GEMINI_API_KEY ?? '';
const model = import.meta.env.GEMINI_MODEL ?? '';

function only<Op extends ProposalInput['op']>(proposals: ProposalInput[], op: Op) {
  return proposals.filter(
    (proposal): proposal is Extract<ProposalInput, { op: Op }> => proposal.op === op,
  );
}

describe.skipIf(apiKey === '' || model === '')('Librarian, capture A1, real Gemini', () => {
  it('files the session and proposes the expected changes', async ({ skip }) => {
    const store = fakeStore();
    const ai = createGeminiProvider({ apiKey, model });
    try {
      await fileCaptureWithAi(
        { ai, store, model, newId: () => crypto.randomUUID() },
        { capture_id: IDS.capture, now: NOW, space_hint: null },
      );
    } catch (error) {
      if (error instanceof AiQuotaError) {
        console.warn('::notice::Quota Gemini atteint : évaluation du Bibliothécaire sautée.');
        skip();
      }
      // Busy even after the provider's new attempts: this says nothing of the prompt.
      if (isTransientAiError(error)) {
        console.warn('::notice::Gemini surchargé : évaluation du Bibliothécaire sautée.');
        skip();
      }
      throw error;
    }

    const filed = store.fileWithAi.mock.calls[0]?.[0];
    expect(filed).toBeDefined();
    if (!filed) return;
    console.log(JSON.stringify({ session: filed.session, proposals: filed.proposals }, null, 2));

    expect(filed.session).toMatchObject({
      space_id: IDS.guitare,
      date: '2026-12-13',
      duration_min: 45,
    });
    expect(filed.session.content_text).toMatch(/wonderwall/i);

    const updates = only(filed.proposals, 'update_entry');
    expect(updates.map((update) => update.target_entry_id)).toEqual([IDS.wonderwall]);
    expect(updates[0]?.payload.fields).toMatchObject({ statut: 'appris', capo: 2, bpm: 87 });
    expect(updates[0]?.payload.fields.grattage).toEqual(expect.stringContaining('↓'));

    const creates = only(filed.proposals, 'create_entry');
    expect(creates.map((create) => normalizeWords(create.payload.title))).toEqual([
      'hotel california',
    ]);
    expect(creates[0]?.payload).toMatchObject({
      type_id: IDS.morceau,
      space_ids: [IDS.guitare],
      fields: { statut: 'a_apprendre' },
    });

    const links = only(filed.proposals, 'link').map((link) => link.payload.to);
    expect(links).toEqual(
      expect.arrayContaining([{ entry_id: IDS.wonderwall }, { proposal_id: creates[0]?.id }]),
    );
    expect(links).toHaveLength(2);

    // Capo, BPM and strumming have their fields: nothing to add to the type.
    expect(only(filed.proposals, 'add_field')).toEqual([]);
  });
});
