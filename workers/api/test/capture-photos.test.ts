import { type AiProvider, type GenerateStructuredInput } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { buildLibrarianPrompt, type LibrarianContext } from '../src/librarian/context';
import { fileCaptureWithAi } from '../src/librarian/file';
import { a1Answer, fakeStore, IDS, NOW, sequentialIds, SPACES, TYPES } from './fixtures';

// Photos and files joined to a capture (step 12 lot 1): the Librarian reads the photos with the
// text, and is told the names of the other files.

function context(overrides: Partial<LibrarianContext> = {}): LibrarianContext {
  return {
    rawText: 'Révision des kana ce soir.',
    now: NOW,
    spaces: SPACES,
    types: TYPES,
    entries: [],
    skills: [],
    spaceHint: null,
    profile: '',
    ...overrides,
  };
}

function fakeAi(data: unknown) {
  return {
    generateText: vi.fn(() => Promise.reject(new Error('not used'))),
    generateStructured: vi.fn((_input: GenerateStructuredInput) =>
      Promise.resolve({
        data,
        model: 'gemini-test-001',
        usage: { inputTokens: 1, outputTokens: 1 },
      }),
    ),
  } satisfies AiProvider;
}

const PHOTO = { mimeType: 'image/jpeg', data: new Uint8Array([0xff, 0xd8, 0xff]).buffer };

describe('the Librarian’s prompt with files', () => {
  it('says how many photos come with the text, and names the files it does not read', () => {
    const { prompt, system } = buildLibrarianPrompt(
      context({ photos: 2, otherFiles: ['cours 3.pdf', 'notes.txt'] }),
    );
    expect(system).toContain('Les photos jointes');
    expect(prompt).toContain("2 photos sont jointes au récit, dans l'ordre.");
    expect(prompt).toContain(
      'Fichiers joints, que tu ne lis pas : « cours 3.pdf », « notes.txt ».',
    );
    expect(prompt).toContain('Le texte :\n<<<\nRévision des kana ce soir.\n>>>');
  });

  it('says when the capture is only its files', () => {
    const { prompt } = buildLibrarianPrompt(context({ rawText: '  ', photos: 1 }));
    expect(prompt).toContain('Une photo est jointe au récit.');
    expect(prompt).toContain("Le texte : aucun, le récit n'est que ses fichiers joints.");
    expect(prompt).not.toContain('<<<');
  });

  it('says nothing of files when there are none', () => {
    const { prompt } = buildLibrarianPrompt(context());
    expect(prompt).not.toContain('jointe');
    expect(prompt).not.toContain('Fichiers joints');
  });
});

describe('fileCaptureWithAi with photos', () => {
  const request = { capture_id: IDS.capture, now: NOW, space_hint: null };

  it('sends the photos with the prompt and files the capture', async () => {
    const store = fakeStore({
      capture: { id: IDS.capture, raw_text: 'Kana du soir, voir la photo.', status: 'new' },
      attachments: { photos: [PHOTO], others: ['fiche.pdf'] },
    });
    const ai = fakeAi(a1Answer());

    const filed = await fileCaptureWithAi(
      { ai, store, model: 'gemini-test', newId: sequentialIds() },
      request,
    );

    expect(store.captureAttachments).toHaveBeenCalledWith(IDS.capture, 5);
    const input = ai.generateStructured.mock.calls[0]?.[0];
    expect(input?.images).toEqual([PHOTO]);
    expect(input?.prompt).toContain('Une photo est jointe au récit.');
    expect(input?.prompt).toContain('« fiche.pdf »');
    expect(filed.session_id).toBe(IDS.session);
  });

  it('files a capture of photos only, without searching words it does not have', async () => {
    const store = fakeStore({
      capture: { id: IDS.capture, raw_text: '', status: 'new' },
      attachments: { photos: [PHOTO, PHOTO], others: [] },
    });
    const ai = fakeAi(a1Answer());

    await fileCaptureWithAi({ ai, store, model: 'gemini-test', newId: sequentialIds() }, request);

    expect(store.searchEntries).not.toHaveBeenCalledWith('', expect.anything());
    const input = ai.generateStructured.mock.calls[0]?.[0];
    expect(input?.images).toHaveLength(2);
    expect(input?.prompt).toContain('Le texte : aucun');
    expect(store.fileWithAi.mock.calls[0]?.[0].rawText).toBe('');
  });

  it('sends no image without photos', async () => {
    const store = fakeStore();
    const ai = fakeAi(a1Answer());
    await fileCaptureWithAi({ ai, store, model: 'gemini-test', newId: sequentialIds() }, request);
    expect(ai.generateStructured.mock.calls[0]?.[0]).not.toHaveProperty('images');
  });
});
