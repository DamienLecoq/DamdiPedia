import type { ProposalInput } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { createGeminiProvider } from '../../src/ai/gemini';
import { fileCaptureWithAi } from '../../src/librarian/file';
import { fakeStore, IDS, NOW } from '../fixtures';
import { apiKey, model, noGemini, real } from './real';

// Regression test of the Librarian's prompt for the skills (step 3, lot 3): a session of Japanese
// that says one thing to know of "Katakana" is acquired, and not the other, told to the real
// Gemini. Run by `npm run eval:librarian`; skipped without GEMINI_API_KEY and GEMINI_MODEL. One
// call on the free quota per case.

const TEXT =
  'Leçon vidéo de 20 minutes sur les katakana : j’ai vu la présentation, c’est bon. ' +
  'Les règles de katakanisation, ce sera pour la prochaine fois.';

describe.skipIf(noGemini)('Librarian, skills, real Gemini', () => {
  it('checks what the session says acquired, and only that', async ({ skip }) => {
    const store = fakeStore({ capture: { id: IDS.capture, raw_text: TEXT, status: 'new' } });
    const ai = createGeminiProvider({ apiKey, model });
    await real(
      () =>
        fileCaptureWithAi(
          { ai, store, model, newId: () => crypto.randomUUID() },
          { capture_id: IDS.capture, now: NOW, space_hint: null },
        ),
      skip,
      'des compétences',
    );

    const filed = store.fileWithAi.mock.calls[0]?.[0];
    expect(filed).toBeDefined();
    if (!filed) return;
    console.log(JSON.stringify({ session: filed.session, proposals: filed.proposals }, null, 2));

    expect(filed.session).toMatchObject({ space_id: IDS.japonais, duration_min: 20 });
    const of = <Op extends ProposalInput['op']>(op: Op) =>
      filed.proposals.filter(
        (proposal): proposal is Extract<ProposalInput, { op: Op }> => proposal.op === op,
      );
    expect(of('check_item').map((proposal) => proposal.payload.item_id)).toEqual([
      IDS.presentation,
    ]);
    expect(of('add_evidence').map((proposal) => proposal.payload.skill_id)).toEqual([IDS.katakana]);
    // Nothing to create: a skill is not an entry to file.
    expect(of('create_entry')).toEqual([]);
  });

  // Step 4, lot 5 (spec 8.9): a mock exam taken in Gemini Notebook, told on return, becomes a
  // session of the space, with its mark, and evidence for the skill.
  it('files a mock exam taken in Gemini Notebook as a session and evidence', async ({ skip }) => {
    const exam =
      'Examen blanc sur les katakana dans Gemini Notebook : 14/20, en 25 minutes. ' +
      'Je confonds encore ソ et ン.';
    const store = fakeStore({ capture: { id: IDS.capture, raw_text: exam, status: 'new' } });
    const ai = createGeminiProvider({ apiKey, model });
    await real(
      () =>
        fileCaptureWithAi(
          { ai, store, model, newId: () => crypto.randomUUID() },
          { capture_id: IDS.capture, now: NOW, space_hint: null },
        ),
      skip,
      'un examen blanc',
    );

    const filed = store.fileWithAi.mock.calls[0]?.[0];
    expect(filed).toBeDefined();
    if (!filed) return;
    console.log(JSON.stringify({ session: filed.session, proposals: filed.proposals }, null, 2));

    expect(filed.session).toMatchObject({ space_id: IDS.japonais, duration_min: 25 });
    expect(JSON.stringify(filed.session)).toMatch(/14 ?\/ ?20/);
    expect(
      filed.proposals
        .filter((proposal) => proposal.op === 'add_evidence')
        .map((proposal) => proposal.payload.skill_id),
    ).toEqual([IDS.katakana]);
  });
});
