import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGeminiProvider } from '../../src/ai/gemini';
import { fileCaptureWithAi } from '../../src/librarian/file';
import { fakeStore, IDS, NOW } from '../fixtures';
import { apiKey, model, noGemini, real } from './real';

// Regression test of the Librarian's prompt for photos (step 12 lot 1): a capture of one photo,
// without a word, told to the real Gemini. The photo is a sheet with « 3. さくら » and « 4. ねて »
// written on it (test/fixtures/feuille-kana.jpg): the session goes to the space of Japanese, and
// its summary says what the sheet shows. Run by `npm run eval:librarian`; skipped without
// GEMINI_API_KEY and GEMINI_MODEL. One call.

describe.skipIf(noGemini)('Librarian, a capture of photos only, real Gemini', () => {
  it('files a sheet of kana in the space of Japanese, and says what it shows', async ({ skip }) => {
    const bytes = readFileSync(new URL('../fixtures/feuille-kana.jpg', import.meta.url));
    const store = fakeStore({
      capture: { id: IDS.capture, raw_text: '', status: 'new' },
      attachments: {
        photos: [
          {
            mimeType: 'image/jpeg',
            data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
          },
        ],
        others: [],
      },
    });
    const ai = createGeminiProvider({ apiKey, model });
    await real(
      () =>
        fileCaptureWithAi(
          { ai, store, model, newId: () => crypto.randomUUID() },
          { capture_id: IDS.capture, now: NOW, space_hint: null },
        ),
      skip,
      'd’un récit en photo',
    );
    const filed = store.fileWithAi.mock.calls[0]?.[0];
    expect(filed).toBeDefined();
    if (!filed) return;
    console.log(JSON.stringify({ session: filed.session, proposals: filed.proposals }, null, 2));

    expect(filed.rawText).toBe('');
    expect(filed.session.space_id).toBe(IDS.japonais);
    // What the photo shows, read on it.
    expect(filed.session.content_text).toMatch(/さくら|ねて|sakura|nete/i);
  });
});
