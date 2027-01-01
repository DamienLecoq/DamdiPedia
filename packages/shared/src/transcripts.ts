import { z } from 'zod';

/**
 * Transcripts of recorded courses (spec 8.8): the sound of an MP4 is read in the browser and sent
 * in chunks of about ten minutes to the api Worker, which has the AI transcribe them. The video is
 * neither sent nor stored; the person opens it in their own player, at the times shown.
 */

export const TRANSCRIPT_KINDS = ['mp4', 'audio', 'youtube'] as const;
export type TranscriptKind = (typeof TRANSCRIPT_KINDS)[number];

const RECORDINGS: Record<string, 'mp4' | 'audio'> = {
  mp4: 'mp4',
  m4v: 'mp4',
  mov: 'mp4',
  m4a: 'audio',
};

/** What a recording is, from its name; null for a file the app does not transcribe. */
export function recordingKind(name: string): 'mp4' | 'audio' | null {
  const extension = /\.([a-z0-9]+)$/i.exec(name.trim())?.[1]?.toLowerCase();
  return extension ? (RECORDINGS[extension] ?? null) : null;
}

/** The extensions accepted, for the file picker. */
export const ACCEPTED_RECORDING_EXTENSIONS = Object.keys(RECORDINGS).map(
  (extension) => `.${extension}`,
);

/** About ten minutes of sound per call to the AI. */
export const TRANSCRIBE_CHUNK_S = 600;

/**
 * The sound is sent as WAV, mono, 16 bits at 16 kHz: the rate the AI hears at. A compressed stream
 * (AAC in ADTS, MP3) has no length written in it: the AI guesses one from its first frames, and
 * stops there (a chunk of 40 s was heard for 27). A WAV says how long it lasts.
 */
export const TRANSCRIBE_SAMPLE_RATE = 16_000;

/** The longest chunk the Worker takes, a little more than TRANSCRIBE_CHUNK_S. */
export const TRANSCRIBE_MAX_S = 660;

/** The most a chunk may weigh: TRANSCRIBE_MAX_S of WAV (21 MB), and a little more. */
export const TRANSCRIBE_MAX_BYTES = 24 * 1024 * 1024;

export const TRANSCRIBE_MIME_TYPES = ['audio/wav'] as const;

/** The topic of the course (the title of its fiche), to write its terms right. */
export const TRANSCRIBE_TOPIC_MAX = 200;

/** A WAV of 16-bit samples, mono, from samples between -1 and 1. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array<ArrayBuffer> {
  const header = 44;
  const bytes = new Uint8Array(header + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  };
  text(0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index] ?? 0));
    view.setInt16(header + index * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return bytes;
}

/** The channels of a sound, mixed into one. */
export function mixDown(channels: readonly Float32Array[]): Float32Array {
  const [first] = channels;
  if (!first) return new Float32Array(0);
  if (channels.length === 1) return first;
  const mixed = new Float32Array(first.length);
  for (const channel of channels) {
    for (let index = 0; index < mixed.length; index += 1) {
      mixed[index] = (mixed[index] ?? 0) + (channel[index] ?? 0) / channels.length;
    }
  }
  return mixed;
}

export const transcriptSegmentSchema = z.object({
  /** From the start of the recording, in seconds. */
  start_s: z.number().nonnegative(),
  end_s: z.number().nonnegative(),
  text: z.string().min(1),
});
export type TranscriptSegment = z.infer<typeof transcriptSegmentSchema>;

/** The Worker's answer for one chunk: its segments, timed from the start of the recording. */
export const transcribeResponseSchema = z.object({
  /** The main language heard, as a code (fr, ja, en…), or null when nothing is said. */
  language: z.string().nullable(),
  segments: z.array(transcriptSegmentSchema),
  /** Written by a model that tells the times right; absent when nobody knows. */
  exact_times: z.boolean().optional(),
});
export type TranscribeResponse = z.infer<typeof transcribeResponseSchema>;

/** What the AI answers: times written as MM:SS from the start of the chunk. */
export const transcribeAnswerSchema = z.object({
  language: z.string(),
  segments: z.array(
    z.object({
      start: z.string(),
      end: z.string(),
      text: z.string(),
    }),
  ),
});
export type TranscribeAnswer = z.infer<typeof transcribeAnswerSchema>;

/** "12:34", "1:02:03" or "75" in seconds; null when it cannot be read. */
export function parseClock(value: string): number | null {
  const parts = value.trim().replace(',', '.').split(':');
  if (parts.length > 3) return null;
  const whole = parts.slice(0, -1);
  if (whole.some((part) => !/^\d+$/.test(part))) return null;
  if (!/^\d+(\.\d+)?$/.test(parts[parts.length - 1] ?? '')) return null;
  const numbers = parts.map(Number);
  if (numbers.slice(1).some((number) => number >= 60)) return null;
  return numbers.reduce((total, number) => total * 60 + number, 0);
}

/** 754 seconds → "12:34"; 3723 → "1:02:03". */
export function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

/** A stretch of a YouTube video the AI watches in one call, in whole seconds from its start. */
export interface VideoStretch {
  index: number;
  startS: number;
  endS: number;
}

/**
 * The stretches of a video of `durationS`, about ten minutes each: a last bit of a minute or less
 * joins the stretch before (TRANSCRIBE_MAX_S allows it).
 */
export function videoStretches(durationS: number, chunkS = TRANSCRIBE_CHUNK_S): VideoStretch[] {
  const end = Math.max(1, Math.ceil(durationS));
  let count = Math.ceil(end / chunkS);
  if (count > 1 && end - (count - 1) * chunkS <= TRANSCRIBE_MAX_S - chunkS) count -= 1;
  return Array.from({ length: count }, (_, index) => ({
    index,
    startS: index * chunkS,
    endS: index === count - 1 ? end : (index + 1) * chunkS,
  }));
}

/** The stretches already saved, from how far the transcript goes. */
export function videoStretchesDone(stretches: readonly VideoStretch[], doneS: number): number {
  return stretches.filter((stretch) => stretch.endS <= doneS + 0.5).length;
}

const VIDEO_ID = z.string().regex(/^[\w-]{11}$/);
const LANGUAGE = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/i;

/**
 * A stretch of a public YouTube video to transcribe (lot added to step 4): the AI watches it from
 * its link. Times in whole seconds from the start of the video.
 */
export const transcribeVideoRequestSchema = z
  .object({
    video_id: VIDEO_ID,
    start_s: z.number().int().min(0).max(86_400),
    end_s: z.number().int().positive(),
    language: z.string().regex(LANGUAGE).nullable(),
    /** The title of the lesson's fiche: the topic of the course. */
    topic: z.string().trim().max(TRANSCRIBE_TOPIC_MAX).nullable(),
    /** Only by a model that tells the times right: what a transcript is made again for. */
    exact_only: z.boolean().optional(),
  })
  .refine(
    (input) => input.end_s > input.start_s && input.end_s - input.start_s <= TRANSCRIBE_MAX_S,
  );
export type TranscribeVideoRequest = z.infer<typeof transcribeVideoRequestSchema>;
