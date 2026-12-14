import type { AiProvider, EnrichAnswer, RewriteAnswer } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { AiQuotaError } from '../src/ai/errors';
import { EntryAiError, type EntryAiDeps } from '../src/entry/ask';
import { buildEnrichPrompt, enrichEntry, loadEnrichContext } from '../src/entry/enrich';
import { docToMarkedText, rewriteEntry } from '../src/entry/rewrite';
import {
  fakeStore,
  IDS,
  KANA,
  NOW,
  sequentialIds,
  WONDERWALL,
  WONDERWALL_ENTRY,
  WONDERWALL_SESSION,
} from './fixtures';

function answering(data: unknown) {
  return {
    generateText: vi.fn(),
    generateStructured: vi.fn((_input: { prompt: string; system?: string }) =>
      Promise.resolve({
        data,
        model: 'gemini-test-001',
        usage: { inputTokens: 10, outputTokens: 5 },
      }),
    ),
  } satisfies AiProvider;
}

const OTHER = {
  ...KANA,
  id: '00000000-0000-4000-8000-0000000000c3',
  type_id: IDS.morceau,
  title: 'Wonderwall (live)',
  space_ids: [IDS.guitare],
};

function deps(
  ai: AiProvider,
  store = fakeStore(),
): EntryAiDeps & { store: ReturnType<typeof fakeStore> } {
  return { ai, store, model: 'gemini-test', newId: sequentialIds() };
}

const REQUEST = { entry_id: IDS.wonderwall, now: NOW };

function enrichAnswer(overrides: Partial<EnrichAnswer> = {}): EnrichAnswer {
  return {
    fields: [
      { key: 'capo', value: '2', quote: 'capo 2', reason: 'Écrit dans tes notes' },
      { key: 'bpm', value: '87', quote: 'à 87 bpm', reason: 'Dit dans ta séance' },
    ],
    links: [{ entry: 'e1', reason: 'Le même morceau, en live' }],
    ...overrides,
  };
}

function enrichStore(options: Parameters<typeof fakeStore>[0] = {}) {
  return fakeStore({
    entry: WONDERWALL_ENTRY,
    links: [WONDERWALL_SESSION],
    entries: [WONDERWALL, OTHER],
    profile: 'Guitare depuis deux ans.',
    ...options,
  });
}

describe('Étoffer', () => {
  it('reads the entry, the sessions about it and other entries', async () => {
    const context = await loadEnrichContext(deps(answering({}), enrichStore()), REQUEST);
    expect(context.emptyFields.map((def) => def.key)).toEqual(['capo', 'bpm', 'grattage']);
    expect(context.sessions).toEqual([WONDERWALL_SESSION]);
    expect(context.candidates.map((row) => row.id)).toEqual([OTHER.id]);

    const { prompt, refs, schema } = buildEnrichPrompt(context);
    expect(prompt).toContain('Guitare depuis deux ans.');
    expect(prompt).toContain('samedi 12 décembre 2026 : « Wonderwall en entier à 87 bpm. »');
    expect(prompt).toContain('- capo (« Capo ») : nombre, de 0 à 12');
    expect(prompt).toContain('- statut (« Statut ») : En cours');
    expect(prompt).toContain('e1 : « Wonderwall (live) »');
    expect(prompt).not.toContain(IDS.wonderwall);
    expect([...refs]).toEqual([['e1', OTHER.id]]);
    expect(JSON.stringify(schema)).toContain('"enum":["capo","bpm","grattage"]');
  });

  it('proposes values the base gives and links to entries it was shown', async () => {
    const run = deps(answering(enrichAnswer()), enrichStore());
    expect(await enrichEntry(run, REQUEST)).toEqual({
      ids: [
        '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000002',
        '00000000-0000-4000-8000-000000000003',
      ],
      applied: 0,
      pending: 3,
    });
    const [entryId, kind, proposals] = run.store.storeEntryProposals.mock.calls[0]!;
    expect([entryId, kind]).toEqual([IDS.wonderwall, 'enrich']);
    expect(proposals).toMatchObject([
      {
        op: 'update_entry',
        target_entry_id: IDS.wonderwall,
        payload: { fields: { capo: 2 }, only_empty: true },
        quote: 'capo 2',
      },
      { op: 'update_entry', payload: { fields: { bpm: 87 }, only_empty: true } },
      {
        op: 'link',
        target_entry_id: OTHER.id,
        payload: {
          from: { entry_id: IDS.wonderwall },
          to: { entry_id: OTHER.id },
          kind: 'related_to',
        },
        preview: { title: 'Wonderwall (live)', type_name: 'Morceau' },
      },
    ]);
    expect(run.store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'enrich', ok: true }),
    );
  });

  it('drops what the base does not say, filled fields and unknown references', async () => {
    const run = deps(
      answering(
        enrichAnswer({
          fields: [
            { key: 'capo', value: '3', quote: 'capo 3', reason: 'Inventé' },
            { key: 'statut', value: 'Appris', quote: 'capo 2', reason: 'Déjà rempli' },
            { key: 'bpm', value: 'vite', quote: 'à 87 bpm', reason: 'Pas un nombre' },
          ],
          links: [{ entry: 'e7', reason: 'Inconnue' }],
        }),
      ),
      enrichStore(),
    );
    expect(await enrichEntry(run, REQUEST)).toMatchObject({ ids: [], pending: 0 });
  });

  it('does not call the AI when there is nothing to look for', async () => {
    const ai = answering(enrichAnswer());
    const store = enrichStore({
      entry: { ...WONDERWALL_ENTRY, content_text: '', content: null },
      links: [],
      entries: [WONDERWALL],
    });
    expect(await enrichEntry(deps(ai, store), REQUEST)).toMatchObject({ ids: [], pending: 0 });
    expect(ai.generateStructured).not.toHaveBeenCalled();
    expect(store.storeEntryProposals).toHaveBeenCalledWith(IDS.wonderwall, 'enrich', []);
  });

  it('refuses an entry that is missing, in the trash or a session', async () => {
    const code = (store: ReturnType<typeof fakeStore>) =>
      enrichEntry(deps(answering(enrichAnswer()), store), REQUEST).then(
        () => null,
        (error: unknown) => (error instanceof EntryAiError ? error.code : 'other'),
      );
    expect(await code(enrichStore({ entry: null }))).toBe('not_found');
    expect(
      await code(
        enrichStore({ entry: { ...WONDERWALL_ENTRY, deleted_at: '2026-12-13T10:00:00Z' } }),
      ),
    ).toBe('not_found');
    expect(
      await code(enrichStore({ entry: { ...WONDERWALL_ENTRY, system_kind: 'session' } })),
    ).toBe('not_enrichable');
  });

  it('logs a failed call and lets the quota error through', async () => {
    const ai = answering(null);
    ai.generateStructured.mockRejectedValue(new AiQuotaError());
    const run = deps(ai, enrichStore());
    await expect(enrichEntry(run, REQUEST)).rejects.toBeInstanceOf(AiQuotaError);
    expect(run.store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'enrich', ok: false, model: 'gemini-test' }),
    );
    expect(run.store.storeEntryProposals).not.toHaveBeenCalled();
  });
});

const NOTES = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'cours 3' }] },
    {
      type: 'paragraph',
      content: [{ type: 'text', text: 'les types primitifs int long attention overflow' }],
    },
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'int 32 bits' }] }],
        },
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'long 64 bits' }] }],
        },
      ],
    },
  ],
};
const NOTES_TEXT =
  'cours 3\nles types primitifs int long attention overflow\nint 32 bits\nlong 64 bits';

function rewriteStore(content: unknown = NOTES, text = NOTES_TEXT) {
  return fakeStore({ entry: { ...WONDERWALL_ENTRY, content, content_text: text } });
}

function rewriteAnswer(overrides: Partial<RewriteAnswer> = {}): RewriteAnswer {
  return {
    already_clean: false,
    blocks: [
      { kind: 'title', text: 'Cours 3' },
      { kind: 'paragraph', text: 'Les types primitifs : int et long. Attention à l’overflow.' },
      { kind: 'bullet', text: 'int : 32 bits' },
      { kind: 'bullet', text: 'long : 64 bits' },
    ],
    ...overrides,
  };
}

describe('Réécrire proprement', () => {
  it('shows the AI the structure of the notes', () => {
    expect(docToMarkedText(NOTES)).toBe(
      '## cours 3\nles types primitifs int long attention overflow\n- int 32 bits\n- long 64 bits',
    );
  });

  it('proposes the clean text, with the text it was made from', async () => {
    const ai = answering(rewriteAnswer());
    const run = deps(ai, rewriteStore());
    expect(await rewriteEntry(run, REQUEST)).toMatchObject({ pending: 1 });
    const [, kind, proposals] = run.store.storeEntryProposals.mock.calls[0]!;
    expect(kind).toBe('rewrite');
    expect(proposals[0]).toMatchObject({
      op: 'rewrite_entry',
      target_entry_id: IDS.wonderwall,
      payload: {
        content_text:
          'Cours 3\nLes types primitifs : int et long. Attention à l’overflow.\nint : 32 bits\nlong : 64 bits',
        before_text: NOTES_TEXT,
        content: {
          type: 'doc',
          content: [
            { type: 'heading', attrs: { level: 2 } },
            { type: 'paragraph' },
            { type: 'bulletList', content: [{ type: 'listItem' }, { type: 'listItem' }] },
          ],
        },
      },
    });
    expect(ai.generateStructured.mock.calls[0]?.[0]?.prompt).toContain('- int 32 bits');
    expect(run.store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'rewrite', ok: true }),
    );
  });

  it('says when the text is already clean', async () => {
    const run = deps(answering(rewriteAnswer({ already_clean: true, blocks: [] })), rewriteStore());
    expect(await rewriteEntry(run, REQUEST)).toEqual({
      ids: [],
      applied: 0,
      pending: 0,
      already_clean: true,
    });
  });

  it('refuses an answer that drops most of the text', async () => {
    const run = deps(
      answering(rewriteAnswer({ blocks: [{ kind: 'paragraph', text: 'Types.' }] })),
      rewriteStore(),
    );
    await expect(rewriteEntry(run, REQUEST)).rejects.toMatchObject({ code: 'bad_answer' });
    expect(run.store.logUsage).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
  });

  it('does not rewrite rich content, nor a text too short', async () => {
    const table = { type: 'doc', content: [{ type: 'table', content: [] }, ...NOTES.content] };
    const ai = answering(rewriteAnswer());
    await expect(rewriteEntry(deps(ai, rewriteStore(table)), REQUEST)).rejects.toMatchObject({
      code: 'not_rewritable',
    });
    const short = { type: 'doc', content: [NOTES.content[0]] };
    await expect(
      rewriteEntry(deps(ai, rewriteStore(short, 'cours 3')), REQUEST),
    ).rejects.toMatchObject({ code: 'not_rewritable' });
    expect(ai.generateStructured).not.toHaveBeenCalled();
  });
});
