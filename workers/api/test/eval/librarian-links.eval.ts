import { normalizeWords, type ProposalInput } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { AiQuotaError, isTransientAiError } from '../../src/ai/errors';
import { createGeminiProvider } from '../../src/ai/gemini';
import { fileCaptureWithAi } from '../../src/librarian/file';
import type { ContextEntry, ContextType } from '../../src/librarian/store';
import { fakeStore, IDS, NOW } from '../fixtures';

// Regression test of the Librarian's links to an entry (step 2, lot 5): a games space whose type
// Jeu links to a Série. Two new games told to the real Gemini: "Tears of the Kingdom" links to the
// series "The Legend of Zelda", which exists, while "Hollow Knight" links to nothing, as its series
// is not in the base. Run by `npm run eval:librarian` with GEMINI_API_KEY and GEMINI_MODEL set;
// skipped without them. Each run is one call on the free quota.
const apiKey = import.meta.env.GEMINI_API_KEY ?? '';
const model = import.meta.env.GEMINI_MODEL ?? '';

const GAMES = '00000000-0000-4000-8000-0000000000a9';
const GAME = '00000000-0000-4000-8000-0000000000b8';
const SERIES = '00000000-0000-4000-8000-0000000000b9';
const ZELDA = '00000000-0000-4000-8000-0000000000c8';
const MARIO = '00000000-0000-4000-8000-0000000000c9';

const TYPES: ContextType[] = [
  {
    id: GAME,
    name: 'Jeu',
    fields: [
      {
        key: 'statut',
        label: 'Statut',
        kind: 'status',
        options: [
          { value: 'backlog', label: 'Backlog' },
          { value: 'en_cours', label: 'En cours' },
          { value: 'fini', label: 'Fini' },
          { value: 'abandonne', label: 'Abandonné' },
        ],
      },
      {
        key: 'plateforme',
        label: 'Plateforme',
        kind: 'select',
        options: [
          { value: 'switch_2', label: 'Switch 2' },
          { value: 'pc', label: 'PC' },
        ],
      },
      { key: 'serie', label: 'Série', kind: 'entry_ref', ref_type_id: SERIES },
    ],
    space_ids: [GAMES],
  },
  { id: SERIES, name: 'Série', fields: [], space_ids: [GAMES] },
];

function series(id: string, title: string): ContextEntry {
  return {
    id,
    type_id: SERIES,
    title,
    fields: {},
    updated_at: '2026-12-01T10:00:00Z',
    space_ids: [GAMES],
  };
}

const TEXT =
  'Ce soir j’ai commencé Tears of the Kingdom sur Switch 2, deux heures. ' +
  'Un ami m’a aussi conseillé Hollow Knight sur PC.';

function only<Op extends ProposalInput['op']>(proposals: ProposalInput[], op: Op) {
  return proposals.filter(
    (proposal): proposal is Extract<ProposalInput, { op: Op }> => proposal.op === op,
  );
}

describe.skipIf(apiKey === '' || model === '')('Librarian, links to an entry, real Gemini', () => {
  it('links a game to its series when the series exists, and only then', async ({ skip }) => {
    const store = fakeStore({
      capture: { id: IDS.capture, raw_text: TEXT, status: 'new' },
      spaces: [{ id: GAMES, name: 'Jeux vidéo', description: null }],
      types: TYPES,
      entries: [series(ZELDA, 'The Legend of Zelda'), series(MARIO, 'Super Mario')],
      // The text names neither series: they come with the type the link points to.
      searchable: [],
    });
    const ai = createGeminiProvider({ apiKey, model });
    try {
      await fileCaptureWithAi(
        { ai, store, model, newId: () => crypto.randomUUID() },
        { capture_id: IDS.capture, now: NOW, space_hint: null },
      );
    } catch (error) {
      if (error instanceof AiQuotaError) {
        console.warn('::notice::Quota Gemini atteint : évaluation des liens sautée.');
        skip();
      }
      if (isTransientAiError(error)) {
        console.warn('::notice::Gemini surchargé : évaluation des liens sautée.');
        skip();
      }
      throw error;
    }

    const filed = store.fileWithAi.mock.calls[0]?.[0];
    expect(filed).toBeDefined();
    if (!filed) return;
    console.log(JSON.stringify(filed.proposals, null, 2));

    const creates = only(filed.proposals, 'create_entry');
    const game = (name: string) =>
      creates.find((create) => normalizeWords(create.payload.title).includes(name));
    const totk = game('tears of the kingdom');
    const hollow = game('hollow knight');
    expect(totk?.payload.type_id).toBe(GAME);
    expect(hollow?.payload.type_id).toBe(GAME);
    expect(totk?.payload.fields.serie).toBe(ZELDA);
    expect(totk?.preview.titles).toEqual({ [ZELDA]: 'The Legend of Zelda' });
    // Its series is not in the base: no link, and no series created for it.
    expect(hollow?.payload.fields.serie).toBeUndefined();
    expect(creates.every((create) => create.payload.type_id === GAME)).toBe(true);
  });
});
