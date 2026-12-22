import {
  formatClock,
  parseClock,
  transcribeAnswerSchema,
  youtubeVideoUrl,
  type AiProvider,
  type GenerateStructuredResult,
  type TranscribeAnswer,
  type TranscribeResponse,
  type TranscriptSegment,
} from '@damdipedia/shared';
import { z } from 'zod';
import type { LibrarianStore } from '../librarian/store';
import { logUsage } from '../usage';

/**
 * The transcript of a chunk of a recorded course (spec 8.8): about ten minutes of sound, which the
 * app cut from the video. The AI writes what is said, in segments timed from the start of the
 * chunk; they are moved here to the time of the recording. Nothing is stored: the app saves them.
 */

export const FEATURE = 'transcribe';

export class TranscribeError extends Error {
  readonly code: 'bad_answer' | 'unavailable';

  constructor(code: TranscribeError['code']) {
    super(code);
    this.name = 'TranscribeError';
    this.code = code;
  }
}

export const SYSTEM = `Tu transcris le son d'un cours enregistré, pour DamdiPedia, le journal de bord d'une personne qui apprend.
- Écris ce qui est dit, mot pour mot, dans la langue où c'est dit. Un mot d'une autre langue s'écrit comme dans cette langue : du japonais en kana ou en kanji, comme on l'écrit en japonais.
- Ne résume pas, ne reformule pas, n'ajoute rien. Laisse de côté les hésitations (« euh », « hum ») et les bruits.
- Découpe en segments qui suivent les phrases dites : une à trois phrases, de 5 à 30 secondes environ.
- start et end : quand le segment commence et finit, en MM:SS depuis le début de cet extrait (00:00). Ils suivent l'ordre du son et ne dépassent pas sa durée.
- Quand rien n'est dit (silence, musique), aucun segment.
- language : le code de la langue surtout parlée (fr, en, ja…).`;

/** Ten minutes of speech in segments: a few thousand words, with their times. */
const MAX_OUTPUT_TOKENS = 32_768;

export function transcribePrompt(
  durationS: number,
  language: string | null,
  topic: string | null = null,
): string {
  return [
    `Cet extrait dure ${formatClock(Math.ceil(durationS))}.`,
    topic ? `Le cours porte sur « ${topic} » : écris ses termes comme ce sujet les écrit.` : '',
    language ? `Le cours est surtout en « ${language} ».` : '',
    'Transcris-le.',
  ]
    .filter((line) => line !== '')
    .join(' ');
}

const round = (seconds: number) => Math.round(seconds * 10) / 10;

/**
 * The segments of the answer, moved to the time of the recording: times that cannot be read take
 * the end of the segment before; none goes past the chunk; one said twice in a row is kept once.
 */
export function readTranscribeAnswer(
  data: unknown,
  chunk: { startS: number; durationS: number },
): TranscribeResponse {
  return readTimed(transcribeAnswerSchema.parse(data), chunk.startS, 0, chunk.durationS);
}

/**
 * The segments of an answer whose times, read between `min` and `max`, are moved by `offset` to
 * the time of the recording.
 */
function readTimed(
  answer: TranscribeAnswer,
  offset: number,
  min: number,
  max: number,
): TranscribeResponse {
  const segments: TranscriptSegment[] = [];
  let previousEnd = min;
  let previousText = '';
  const timed = answer.segments
    .map((segment, index) => ({ segment, index, start: parseClock(segment.start) }))
    .sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity) || a.index - b.index);
  for (const { segment, start } of timed) {
    const text = segment.text.replace(/\s+/g, ' ').trim();
    if (text === '' || text === previousText) continue;
    const from = Math.min(Math.max(start ?? previousEnd, min), max);
    const end = parseClock(segment.end);
    const to = Math.min(Math.max(end ?? from, from), max);
    segments.push({ start_s: round(offset + from), end_s: round(offset + to), text });
    previousEnd = to;
    previousText = text;
  }
  const language = answer.language.trim().toLowerCase().slice(0, 20);
  return { language: language.length >= 2 ? language : null, segments };
}

export interface TranscribeDeps {
  ai: AiProvider;
  store: Pick<LibrarianStore, 'logUsage'>;
  model: string;
}

export async function transcribeChunk(
  deps: TranscribeDeps,
  chunk: {
    audio: ArrayBuffer;
    mimeType: string;
    startS: number;
    durationS: number;
    language: string | null;
    /** The title of the course's fiche, or null. */
    topic?: string | null;
  },
): Promise<TranscribeResponse> {
  if (!deps.ai.transcribe) throw new TranscribeError('unavailable');
  let result: GenerateStructuredResult;
  try {
    result = await deps.ai.transcribe({
      audio: chunk.audio,
      mimeType: chunk.mimeType,
      system: SYSTEM,
      prompt: transcribePrompt(chunk.durationS, chunk.language, chunk.topic ?? null),
      schema: z.toJSONSchema(transcribeAnswerSchema),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
    });
  } catch (error) {
    await logUsage(deps.store, {
      feature: FEATURE,
      model: deps.model,
      inputTokens: 0,
      outputTokens: 0,
      ok: false,
    });
    throw error;
  }
  let answer: TranscribeResponse | null;
  try {
    answer = readTranscribeAnswer(result.data, chunk);
  } catch {
    answer = null;
  }
  await logUsage(deps.store, {
    feature: FEATURE,
    model: result.model,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    ok: answer !== null,
  });
  if (answer === null) throw new TranscribeError('bad_answer');
  return answer;
}

// YouTube videos (lot added to step 4) ------------------------------------------------------------

export const VIDEO_SYSTEM = `Tu transcris une vidéo YouTube d'un cours, pour DamdiPedia, le journal de bord d'une personne qui apprend.
- Écris ce qui est dit, mot pour mot, dans la langue où c'est dit. Un mot d'une autre langue s'écrit comme dans cette langue : du japonais en kana ou en kanji, comme on l'écrit en japonais.
- Ne résume pas, ne reformule pas, n'ajoute rien. Laisse de côté les hésitations (« euh », « hum »), les bruits, et ce qui est seulement écrit à l'écran.
- Découpe en segments qui suivent les phrases dites : une à trois phrases, de 5 à 30 secondes environ.
- start et end : quand le segment commence et finit, depuis le début de la vidéo entière (pas du passage regardé), en MM:SS, ou H:MM:SS au-delà d'une heure. Ils suivent l'ordre de la vidéo et restent dans le passage regardé.
- Quand rien n'est dit (silence, musique), aucun segment.
- language : le code de la langue surtout parlée (fr, en, ja…).`;

export function transcribeVideoPrompt(
  stretch: { startS: number; endS: number },
  language: string | null,
  topic: string | null,
): string {
  return [
    stretch.startS === 0
      ? `Regarde la vidéo du début jusqu'à ${formatClock(stretch.endS)}.`
      : `Regarde la vidéo de ${formatClock(stretch.startS)} à ${formatClock(stretch.endS)}.`,
    topic ? `Le cours porte sur « ${topic} » : écris ses termes comme ce sujet les écrit.` : '',
    language ? `Le cours est surtout en « ${language} ».` : '',
    'Transcris ce passage.',
  ]
    .filter((line) => line !== '')
    .join(' ');
}

/**
 * The segments of a stretch of a video, timed from the start of the video and kept within the
 * stretch. Asked for times from the start of the video, the AI gives them; should it count from the
 * start of the stretch instead (every segment before it), they are moved there.
 */
export function readVideoAnswer(
  data: unknown,
  stretch: { startS: number; endS: number },
): TranscribeResponse {
  const answer = transcribeAnswerSchema.parse(data);
  const starts = answer.segments
    .map((segment) => parseClock(segment.start))
    .filter((start): start is number => start !== null);
  const relative =
    stretch.startS > 0 && starts.length > 0 && starts.every((start) => start < stretch.startS - 1);
  return relative
    ? readTimed(answer, stretch.startS, 0, stretch.endS - stretch.startS)
    : readTimed(answer, 0, stretch.startS, stretch.endS);
}

export async function transcribeVideo(
  deps: TranscribeDeps,
  stretch: {
    videoId: string;
    startS: number;
    endS: number;
    language: string | null;
    topic: string | null;
  },
): Promise<TranscribeResponse> {
  if (!deps.ai.transcribeVideo) throw new TranscribeError('unavailable');
  let result: GenerateStructuredResult;
  try {
    result = await deps.ai.transcribeVideo({
      url: youtubeVideoUrl(stretch.videoId),
      startS: stretch.startS,
      endS: stretch.endS,
      system: VIDEO_SYSTEM,
      prompt: transcribeVideoPrompt(stretch, stretch.language, stretch.topic),
      schema: z.toJSONSchema(transcribeAnswerSchema),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
    });
  } catch (error) {
    await logUsage(deps.store, {
      feature: FEATURE,
      model: deps.model,
      inputTokens: 0,
      outputTokens: 0,
      ok: false,
    });
    throw error;
  }
  let answer: TranscribeResponse | null;
  try {
    answer = readVideoAnswer(result.data, stretch);
  } catch {
    answer = null;
  }
  await logUsage(deps.store, {
    feature: FEATURE,
    model: result.model,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    ok: answer !== null,
  });
  if (answer === null) throw new TranscribeError('bad_answer');
  return answer;
}
