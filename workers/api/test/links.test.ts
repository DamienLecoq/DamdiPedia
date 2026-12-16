import type { AiProvider, GenerateStructuredInput, LibrarianAnswer } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { checkAnswer } from '../src/librarian/check';
import { buildLibrarianPrompt, type LibrarianContext } from '../src/librarian/context';
import { fileCaptureWithAi } from '../src/librarian/file';
import type { ContextEntry, ContextType } from '../src/librarian/store';
import { fakeStore, IDS, NOW, sequentialIds } from './fixtures';

/**
 * Links to an entry (entry_ref) filled by the Librarian (step 2, lot 5): "Tears of the Kingdom" →
 * the series "The Legend of Zelda", when that entry exists, never made up.
 */

const GAMES = '00000000-0000-4000-8000-0000000000a9';
const GAME = '00000000-0000-4000-8000-0000000000b8';
const SERIES = '00000000-0000-4000-8000-0000000000b9';
const ZELDA = '00000000-0000-4000-8000-0000000000c8';
const MARIO = '00000000-0000-4000-8000-0000000000c9';
const TOTK = '00000000-0000-4000-8000-0000000000ca';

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
        ],
      },
      { key: 'serie', label: 'Série', kind: 'entry_ref', ref_type_id: SERIES },
    ],
    space_ids: [GAMES],
  },
  { id: SERIES, name: 'Série', fields: [], space_ids: [GAMES] },
];

function entry(id: string, type_id: string, title: string, fields = {}): ContextEntry {
  return { id, type_id, title, fields, updated_at: '2026-12-10T10:00:00Z', space_ids: [GAMES] };
}

const ZELDA_ENTRY = entry(ZELDA, SERIES, 'The Legend of Zelda');
const MARIO_ENTRY = entry(MARIO, SERIES, 'Super Mario');
const TEXT = 'J’ai commencé Tears of the Kingdom ce soir, deux heures.';

function context(overrides: Partial<LibrarianContext> = {}): LibrarianContext {
  return {
    rawText: TEXT,
    now: NOW,
    spaces: [{ id: GAMES, name: 'Jeux vidéo', description: null }],
    types: TYPES,
    entries: [ZELDA_ENTRY, MARIO_ENTRY],
    skills: [],
    spaceHint: null,
    profile: '',
    ...overrides,
  };
}

type Operation = LibrarianAnswer['operations'][number];

function answer(operations: Operation[]): LibrarianAnswer {
  return {
    session: {
      space: 's1',
      date: '2026-12-13',
      duration_min: 120,
      summary: TEXT,
      mentions: [],
      difficulties: [],
    },
    operations,
    new_fields: [],
    evidence: [],
    checks: [],
  };
}

function createGame(fields: Operation['fields']): Operation {
  return {
    op: 'create_entry',
    entry: null,
    new_ref: 'n1',
    type: 't1',
    title: 'Tears of the Kingdom',
    fields,
    note: null,
    reason: 'Un nouveau jeu',
    quote: 'J’ai commencé Tears of the Kingdom',
  };
}

function check(written: LibrarianAnswer, given = context()) {
  const { refs } = buildLibrarianPrompt(given);
  return checkAnswer({ answer: written, context: given, refs, newId: sequentialIds() });
}

describe('the prompt', () => {
  it('describes a link by the type it points to, and a value by its reference', () => {
    const { prompt, refs } = buildLibrarianPrompt(
      context({
        // The game comes first and points to a series described after it.
        entries: [entry(TOTK, GAME, 'Tears of the Kingdom', { serie: ZELDA }), ZELDA_ENTRY],
      }),
    );
    expect(prompt).toContain(
      '  - serie (« Série ») : lien vers une fiche de type Série (t2) : la référence d’une fiche donnée de ce type'.replace(
        '’',
        "'",
      ),
    );
    expect(prompt).toContain(
      '- e1 : « Tears of the Kingdom », Jeu (t1), espaces : s1 ; serie : e2',
    );
    expect(refs.entries.get('e2')).toBe(ZELDA);
  });
});

describe('checkAnswer', () => {
  it('links a new entry to the entry given, with its title for the review', () => {
    const filed = check(
      answer([
        createGame([
          { key: 'statut', value: 'En cours' },
          { key: 'serie', value: 'e1' },
        ]),
      ]),
    );
    const [created] = filed.proposals;
    expect(created).toMatchObject({
      op: 'create_entry',
      payload: { fields: { statut: 'en_cours', serie: ZELDA } },
      preview: { titles: { [ZELDA]: 'The Legend of Zelda' } },
    });
  });

  it('never keeps a reference made up, of another type, or to the entry itself', () => {
    const game = entry(TOTK, GAME, 'Tears of the Kingdom');
    const given = context({ entries: [ZELDA_ENTRY, game] });
    const filed = check(
      answer([
        createGame([{ key: 'serie', value: 'e9' }]),
        {
          op: 'update_entry',
          entry: 'e2',
          new_ref: null,
          type: null,
          title: null,
          fields: [
            { key: 'serie', value: 'e2' },
            { key: 'statut', value: 'Fini' },
          ],
          note: null,
          reason: '',
          quote: '',
        },
      ]),
      given,
    );
    // The creation names an entry that exists: it becomes a change, without the made-up link.
    expect(filed.proposals.filter((proposal) => proposal.op !== 'link')).toEqual([
      expect.objectContaining({
        op: 'update_entry',
        target_entry_id: TOTK,
        payload: { fields: { statut: 'fini' } },
      }),
    ]);

    const wrongType = check(
      answer([createGame([{ key: 'serie', value: 'e1' }])]),
      context({ entries: [entry(TOTK, GAME, 'Breath of the Wild')] }),
    );
    expect(wrongType.proposals[0]).toMatchObject({ op: 'create_entry', payload: { fields: {} } });
  });

  it('shows the title of the entry a link pointed to before', () => {
    const game = entry(TOTK, GAME, 'Tears of the Kingdom', { serie: MARIO });
    const filed = check(
      answer([
        {
          op: 'update_entry',
          entry: 'e3',
          new_ref: null,
          type: null,
          title: null,
          fields: [{ key: 'serie', value: 'e1' }],
          note: null,
          reason: '',
          quote: '',
        },
      ]),
      context({ entries: [ZELDA_ENTRY, MARIO_ENTRY, game] }),
    );
    expect(filed.proposals[0]).toMatchObject({
      op: 'update_entry',
      payload: { fields: { serie: ZELDA } },
      preview: {
        before: { serie: MARIO },
        titles: { [ZELDA]: 'The Legend of Zelda', [MARIO]: 'Super Mario' },
      },
    });
  });
});

describe('fileCaptureWithAi', () => {
  it('gives the AI the entries a link may point to, even when the text does not name them', async () => {
    const store = fakeStore({
      spaces: [{ id: GAMES, name: 'Jeux vidéo', description: null }],
      types: TYPES,
      entries: [ZELDA_ENTRY, MARIO_ENTRY],
      searchable: [],
    });
    const ai = {
      generateText: vi.fn(() => Promise.reject(new Error('not used'))),
      generateStructured: vi.fn((_input: GenerateStructuredInput) =>
        Promise.resolve({
          data: answer([createGame([{ key: 'serie', value: 'e1' }])]),
          model: 'gemini-test-001',
          usage: { inputTokens: 900, outputTokens: 300 },
        }),
      ),
    } satisfies AiProvider;
    await fileCaptureWithAi(
      { ai, store, model: 'gemini-test', newId: sequentialIds() },
      { capture_id: IDS.capture, now: NOW, space_hint: null },
    );
    expect(store.entriesOfTypes).toHaveBeenCalledWith([SERIES], 30);
    const prompt = ai.generateStructured.mock.calls[0]?.[0].prompt ?? '';
    expect(prompt).toContain('- e1 : « The Legend of Zelda », Série (t2)');
    expect(prompt).toContain('- e2 : « Super Mario », Série (t2)');
  });
});
