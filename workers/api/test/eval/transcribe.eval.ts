import { readFileSync } from 'node:fs';
import {
  audioChunks,
  encodeWav,
  readMp4Audio,
  TRANSCRIBE_SAMPLE_RATE,
  transcribeAnswerSchema,
  type TranscriptSegment,
} from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createGeminiProvider } from '../../src/ai/gemini';
import {
  readTranscribeAnswer,
  SYSTEM,
  transcribeChunk,
  transcribePrompt,
} from '../../src/transcribe/transcribe';
import { fakeStore } from '../fixtures';
import { apiKey, model, noGemini, real } from './real';

// Regression test of the transcripts (step 4 lot 4): a course of 74 seconds in French, read by a
// synthetic voice, its paragraphs apart by two seconds of silence (test/fixtures/cours-hiragana.mp4,
// a video with AAC sound). Its sound is cut as the app cuts it, in chunks of 40 seconds here (ten
// minutes in the app), and sent as the app sends it: decoded, as a WAV at 16 kHz (the browser
// decodes it; here, cours-hiragana.wav, decoded by ffmpeg from the video). Each chunk is
// transcribed by the real Gemini. Run by `npm run eval:transcribe`;
// skipped without GEMINI_API_KEY and GEMINI_MODEL. Two calls.

/** When each paragraph starts, in seconds (from the synthetic voice's files). */
const PARAGRAPHS = {
  bonjour: 0,
  systemes: 11.33,
  voyelles: 25.35,
  ligneK: 37.06,
  conseil: 48.34,
  semaine: 57.36,
  exercice: 66.67,
};
/** How far a time may be from the paragraph's. */
const SLACK_S = 8;

/** The samples of a WAV, 16 bits mono, between -1 and 1. */
function samplesOf(wav: Buffer): Float32Array {
  let offset = 12;
  while (offset + 8 <= wav.length && wav.toString('latin1', offset, offset + 4) !== 'data') {
    offset += 8 + wav.readUInt32LE(offset + 4);
  }
  const count = Math.floor(wav.readUInt32LE(offset + 4) / 2);
  const samples = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    samples[index] = wav.readInt16LE(offset + 8 + index * 2) / 0x8000;
  }
  return samples;
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

describe.skipIf(noGemini)('Transcript of a recorded course, real Gemini', () => {
  it('lists the models that transcribe (for the open question of the spec)', async () => {
    const response = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
      { headers: { 'x-goog-api-key': apiKey } },
    ).catch(() => null);
    const body = (await response?.json().catch(() => null)) as {
      models?: { name: string; supportedGenerationMethods?: string[] }[];
    } | null;
    const names = (body?.models ?? [])
      .map((found) => found.name)
      .filter((name) => /transcri|audio|speech|live/i.test(name));
    console.warn(`::notice::Modèles du son : ${names.join(', ') || 'aucun'}`);
  });

  it('writes what is said, in order, at about the right time', async ({ skip }) => {
    const buffer = readFileSync(new URL('../fixtures/cours-hiragana.mp4', import.meta.url));
    const source = {
      size: buffer.length,
      read: (offset: number, length: number) =>
        Promise.resolve(new Uint8Array(buffer.subarray(offset, offset + length))),
    };
    const audio = await readMp4Audio(source);
    const sound = samplesOf(
      readFileSync(new URL('../fixtures/cours-hiragana.wav', import.meta.url)),
    );
    const ai = createGeminiProvider({ apiKey, model });
    const store = fakeStore();

    const segments: TranscriptSegment[] = [];
    const languages: (string | null)[] = [];
    for await (const chunk of audioChunks(source, audio, 40)) {
      const at = (seconds: number) => Math.round(seconds * TRANSCRIBE_SAMPLE_RATE);
      const wav = encodeWav(
        sound.subarray(at(chunk.startS), at(chunk.startS + chunk.durationS)),
        TRANSCRIBE_SAMPLE_RATE,
      );
      const answer = await real(
        () =>
          transcribeChunk(
            { ai, store, model },
            {
              audio: wav.buffer,
              mimeType: 'audio/wav',
              startS: chunk.startS,
              durationS: chunk.durationS,
              language: languages[0] ?? null,
              // The title of its fiche, as the app gives it.
              topic: 'Les hiragana',
            },
          ),
        skip,
        'de la transcription',
      );
      expect(answer.segments.length, `morceau ${chunk.index}`).toBeGreaterThan(0);
      languages.push(answer.language);
      segments.push(...answer.segments);
    }
    console.log(segments.map((s) => `[${s.start_s}–${s.end_s}] ${s.text}`).join('\n'));

    expect(languages).toEqual(['fr', 'fr']);
    for (let i = 1; i < segments.length; i += 1) {
      expect(segments[i]?.start_s).toBeGreaterThanOrEqual(segments[i - 1]?.start_s ?? 0);
    }
    expect(segments.every((s) => s.end_s <= audio.durationS + 0.5)).toBe(true);

    const all = plain(segments.map((s) => s.text).join(' '));
    for (const word of [
      'hiragana',
      'katakana',
      'kanji',
      'voyelles',
      'espagnol',
      'traits',
      'voix haute',
    ]) {
      expect(all, word).toContain(word);
    }

    // Each paragraph is found at about its time, in both chunks.
    const at = (word: string) => segments.find((s) => plain(s.text).includes(word))?.start_s;
    expect(Math.abs((at('bonjour') ?? 99) - PARAGRAPHS.bonjour)).toBeLessThanOrEqual(SLACK_S);
    expect(Math.abs((at('voyelles') ?? 99) - PARAGRAPHS.voyelles)).toBeLessThanOrEqual(SLACK_S);
    expect(Math.abs((at('memorisation') ?? 0) - PARAGRAPHS.conseil)).toBeLessThanOrEqual(SLACK_S);
    expect(Math.abs((at('semaine prochaine') ?? 0) - PARAGRAPHS.semaine)).toBeLessThanOrEqual(
      SLACK_S,
    );
    expect(Math.abs((at('exercice') ?? 0) - PARAGRAPHS.exercice)).toBeLessThanOrEqual(SLACK_S);
  });

  // Probe for the transcripts of YouTube lessons (lot added to step 4): Gemini watches a public
  // video from its link. « Me at the zoo » (jNQXAC9IVRw), the first YouTube video: 19 seconds,
  // in English, public since 2005. The whole video, then the stretch 8 s → 19 s, which leaves out
  // « elephants » (said at about 3 s): are the times of a stretch counted from its start or from the
  // video's? What does it cost in tokens? Two calls.
  it('transcribes a public YouTube video from its link, and a stretch of it', async ({ skip }) => {
    const ai = createGeminiProvider({ apiKey, model });
    const url = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
    const ask = (stretch: { startS: number; endS: number } | null) =>
      real(
        () =>
          ai.transcribeVideo?.({
            url,
            ...(stretch ?? {}),
            system: SYSTEM,
            prompt: transcribePrompt(
              stretch ? stretch.endS - stretch.startS : 19,
              null,
              'Me at the zoo',
            ),
            schema: z.toJSONSchema(transcribeAnswerSchema),
            maxOutputTokens: 4096,
          }) ?? Promise.reject(new Error('transcribeVideo missing')),
        skip,
        'de la transcription YouTube',
      );

    const whole = await ask(null);
    const wholeAnswer = readTranscribeAnswer(whole.data, { startS: 0, durationS: 19 });
    console.warn(
      `::notice::YouTube, vidéo entière (${whole.model}) : ${whole.usage.inputTokens} jetons en entrée, ${whole.usage.outputTokens} en sortie.`,
    );
    console.log(wholeAnswer.segments.map((s) => `[${s.start_s}–${s.end_s}] ${s.text}`).join('\n'));
    const said = plain(wholeAnswer.segments.map((s) => s.text).join(' '));
    expect(said).toContain('elephant');
    expect(said).toContain('trunk');

    const part = await ask({ startS: 8, endS: 19 });
    const partAnswer = readTranscribeAnswer(part.data, { startS: 0, durationS: 19 });
    const partText = plain(partAnswer.segments.map((s) => s.text).join(' '));
    console.warn(
      `::notice::YouTube, de 8 s à 19 s : ${part.usage.inputTokens} jetons en entrée ; « elephants » ${partText.includes('elephant') ? 'présent (le découpage n’est pas respecté)' : 'absent (découpage respecté)'} ; premiers temps : ${partAnswer.segments
        .slice(0, 3)
        .map((s) => s.start_s)
        .join(', ')} s.`,
    );
    console.log(partAnswer.segments.map((s) => `[${s.start_s}–${s.end_s}] ${s.text}`).join('\n'));
    expect(partText).toContain('trunk');
  });
});
