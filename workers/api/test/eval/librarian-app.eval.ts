import { docBlocks, normalizeWords, type ProposalInput } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { createGeminiProvider } from '../../src/ai/gemini';
import { fileCaptureWithAi } from '../../src/librarian/file';
import {
  APP_TEXT,
  DEFAULT_SESSION_TYPE,
  fakeStore,
  HEVY_TYPE,
  IDS,
  NOW,
  SPACES,
} from '../fixtures';
import { apiKey, model, noGemini, real } from './real';

// Regression test of the Librarian's prompt for the texts of apps (plan, line 54): a training
// app's text, made up, told to the real Gemini. The first time, the app's session type is
// proposed with the table of the exercises; once it exists, the session is filed with it. Run by
// `npm run eval:librarian`; skipped without GEMINI_API_KEY and GEMINI_MODEL. One call per case.

const SPORT = '00000000-0000-4000-8000-0000000000a3';
const spaces = [...SPACES, { id: SPORT, name: 'Sport', description: 'Musculation et course' }];
const capture = { id: IDS.capture, raw_text: APP_TEXT, status: 'new' };

function of<Op extends ProposalInput['op']>(proposals: ProposalInput[], op: Op) {
  return proposals.filter(
    (proposal): proposal is Extract<ProposalInput, { op: Op }> => proposal.op === op,
  );
}

async function fileApp(store: ReturnType<typeof fakeStore>, skip: () => never) {
  const ai = createGeminiProvider({ apiKey, model });
  await real(
    () =>
      fileCaptureWithAi(
        { ai, store, model, newId: () => crypto.randomUUID() },
        { capture_id: IDS.capture, now: NOW, space_hint: null },
      ),
    skip,
    'd’un texte d’app',
  );
  const filed = store.fileWithAi.mock.calls[0]?.[0];
  if (filed) {
    console.log(JSON.stringify({ session: filed.session, proposals: filed.proposals }, null, 2));
  }
  return filed;
}

/** The rows of the session's table, as text: one line per exercise. */
function tableRows(content: unknown): string[] {
  const table = docBlocks(content).find((block) => block.kind === 'table');
  if (table?.kind !== 'table') return [];
  return table.data.rows.map((row) => Object.values(row).join(' | '));
}

describe.skipIf(noGemini)('Librarian, a text from an app, real Gemini', () => {
  it('proposes the app’s session type the first time, with the table of the exercises', async ({
    skip,
  }) => {
    const store = fakeStore({ capture, spaces, sessionTypes: [DEFAULT_SESSION_TYPE] });
    const filed = await fileApp(store, skip);
    expect(filed).toBeDefined();
    if (!filed) return;

    // Told at 18:42 for a start at 17:50, the same day: 52 minutes.
    expect(filed.session).toMatchObject({ space_id: SPORT, date: '2026-12-13', duration_min: 52 });
    expect(filed.session.type_id).toBeUndefined();
    const rows = tableRows(filed.session.content);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/couché/i);
    expect(rows[1]).toMatch(/gainage/i);

    const [type] = of(filed.proposals, 'create_type');
    expect(type).toBeDefined();
    expect(normalizeWords(type?.payload.app ?? '')).toBe('hevy');
    expect(type?.payload.title).toMatch(/^Séance hevy$/i);
    expect(type?.payload.session_title).toMatch(/séance du soir/i);
    expect(docBlocks(type?.payload.template)).toHaveLength(1);
    // Nothing else to propose: the exercises are not entries to follow.
    expect(of(filed.proposals, 'create_entry')).toEqual([]);
  });

  it('files the session with the app’s type once it exists', async ({ skip }) => {
    const store = fakeStore({
      capture,
      spaces,
      sessionTypes: [DEFAULT_SESSION_TYPE, HEVY_TYPE],
    });
    const filed = await fileApp(store, skip);
    expect(filed).toBeDefined();
    if (!filed) return;

    expect(filed.session).toMatchObject({ space_id: SPORT, type_id: HEVY_TYPE.id });
    expect(filed.session.title).toMatch(/séance du soir/i);
    const rows = tableRows(filed.session.content);
    expect(rows).toHaveLength(2);
    // The heaviest load of the bench press, in the column of the type.
    expect(rows[0]).toMatch(/couché.*\| 70$/i);
    expect(of(filed.proposals, 'create_type')).toEqual([]);
  });
});
