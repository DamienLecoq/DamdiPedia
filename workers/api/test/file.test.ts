import type { AiProvider, GenerateStructuredInput } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { AiQuotaError } from '../src/ai/errors';
import { fileCaptureWithAi, LibrarianError } from '../src/librarian/file';
import type { ContextEntry } from '../src/librarian/store';
import {
  a1Answer,
  A1_TEXT,
  fakeStore,
  IDS,
  KANA,
  NOW,
  sequentialIds,
  WONDERWALL,
} from './fixtures';

function fakeAi(data: unknown = a1Answer()) {
  return {
    generateText: vi.fn(() => Promise.reject(new Error('not used'))),
    generateStructured: vi.fn((_input: GenerateStructuredInput) =>
      Promise.resolve({
        data,
        model: 'gemini-test-001',
        usage: { inputTokens: 900, outputTokens: 300 },
      }),
    ),
  } satisfies AiProvider;
}

const REQUEST = { capture_id: IDS.capture, now: NOW, space_hint: IDS.guitare };

function file(store = fakeStore(), ai: AiProvider = fakeAi()) {
  return fileCaptureWithAi({ ai, store, model: 'gemini-test', newId: sequentialIds() }, REQUEST);
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  return error instanceof LibrarianError ? error.code : undefined;
}

describe('fileCaptureWithAi', () => {
  it('files the session and stores the proposals', async () => {
    const store = fakeStore();
    const ai = fakeAi();

    expect(await file(store, ai)).toEqual({
      session_id: IDS.session,
      space_id: IDS.guitare,
      proposals: 4,
      pending: 4,
    });

    const input = ai.generateStructured.mock.calls[0]?.[0];
    expect(input?.prompt).toContain('e1 : « Wonderwall »');
    expect(input?.prompt).toContain('Espace utilisé la dernière fois : s1.');
    expect(input?.schema).toMatchObject({ type: 'object' });
    expect(store.searchEntries).toHaveBeenCalledWith(A1_TEXT, { limit: 12, any: true });
    expect(store.logUsage).toHaveBeenCalledWith({
      feature: 'librarian',
      model: 'gemini-test-001',
      inputTokens: 900,
      outputTokens: 300,
      ok: true,
    });
    const filed = store.fileWithAi.mock.calls[0]?.[0];
    expect(filed).toMatchObject({
      captureId: IDS.capture,
      rawText: A1_TEXT,
      session: { space_id: IDS.guitare, date: '2026-12-13', duration_min: 45 },
    });
    expect(filed?.proposals.map((proposal) => proposal.op)).toEqual([
      'update_entry',
      'create_entry',
      'link',
      'link',
    ]);
  });

  it('gives the AI the entries the capture talks about, then the recent ones', async () => {
    const recent: ContextEntry = { ...KANA, id: '00000000-0000-4000-8000-0000000000c3' };
    const store = fakeStore({ entries: [WONDERWALL, KANA, recent], searchable: [IDS.wonderwall] });
    store.recentEntries.mockResolvedValue([
      { ...recent, title: 'Récente' },
      { id: IDS.wonderwall, type_id: IDS.morceau, title: 'Wonderwall', fields: {}, updated_at: '' },
    ]);
    const ai = fakeAi();
    await file(store, ai);
    const prompt = ai.generateStructured.mock.calls[0]?.[0].prompt ?? '';
    expect(prompt).toContain('- e1 : « Wonderwall »');
    expect(prompt).toContain('- e2 : « Récente »');
    expect(prompt).not.toContain('- e3');
  });

  it('changes an entry found by its title instead of creating it again', async () => {
    const hotel: ContextEntry = {
      id: '00000000-0000-4000-8000-0000000000c9',
      type_id: IDS.morceau,
      title: 'Hotel California',
      fields: {},
      updated_at: '2026-01-01T00:00:00Z',
      space_ids: [IDS.guitare],
    };
    const store = fakeStore({ entries: [WONDERWALL, hotel], searchable: [IDS.wonderwall] });
    await file(store);
    expect(store.searchEntries).toHaveBeenCalledWith('Hotel California', { limit: 5, any: false });
    const filed = store.fileWithAi.mock.calls[0]?.[0];
    expect(filed?.proposals.map((proposal) => [proposal.op, proposal.target_entry_id])).toEqual([
      ['update_entry', IDS.wonderwall],
      ['update_entry', hotel.id],
      ['link', IDS.wonderwall],
      ['link', hotel.id],
    ]);
  });

  it('refuses a capture that does not exist or is already filed, without calling the AI', async () => {
    const ai = fakeAi();
    expect(await codeOf(file(fakeStore({ capture: null }), ai))).toBe('not_found');
    expect(
      await codeOf(
        file(fakeStore({ capture: { id: IDS.capture, raw_text: 'x', status: 'proposed' } }), ai),
      ),
    ).toBe('capture_filed');
    expect(await codeOf(file(fakeStore({ spaces: [] }), ai))).toBe('needs_a_space');
    expect(ai.generateStructured).not.toHaveBeenCalled();
  });

  it('logs a failed call and lets the quota error through', async () => {
    const store = fakeStore();
    const ai = fakeAi();
    ai.generateStructured.mockRejectedValue(new AiQuotaError());
    await expect(file(store, ai)).rejects.toBeInstanceOf(AiQuotaError);
    expect(store.logUsage).toHaveBeenCalledWith({
      feature: 'librarian',
      model: 'gemini-test',
      inputTokens: 0,
      outputTokens: 0,
      ok: false,
    });
    expect(store.fileWithAi).not.toHaveBeenCalled();
  });

  it('refuses an answer of the wrong shape', async () => {
    const store = fakeStore();
    expect(await codeOf(file(store, fakeAi({ session: { space: 's1' } })))).toBe('bad_answer');
    expect(store.logUsage).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
    expect(store.fileWithAi).not.toHaveBeenCalled();
  });

  it('files the capture even when the usage cannot be logged', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = fakeStore();
    store.logUsage.mockRejectedValue(new Error('down'));
    expect(await file(store)).toEqual({
      session_id: IDS.session,
      space_id: IDS.guitare,
      proposals: 4,
      pending: 4,
    });
  });
});
