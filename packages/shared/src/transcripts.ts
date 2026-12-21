import { z } from 'zod';

/**
 * Transcripts of recorded courses (spec 8.8): the sound of an MP4 is read in the browser and sent
 * in chunks of about ten minutes to the api Worker, which has the AI transcribe them. The video is
 * neither sent nor stored; the person opens it in their own player, at the times shown.
 */

export const TRANSCRIPT_KINDS = ['mp4', 'audio'] as const;
export type TranscriptKind = (typeof TRANSCRIPT_KINDS)[number];

const RECORDINGS: Record<string, TranscriptKind> = {
  mp4: 'mp4',
  m4v: 'mp4',
  mov: 'mp4',
  m4a: 'audio',
};

/** What a recording is, from its name; null for a file the app does not transcribe. */
export function recordingKind(name: string): TranscriptKind | null {
  const extension = /\.([a-z0-9]+)$/i.exec(name.trim())?.[1]?.toLowerCase();
  return extension ? (RECORDINGS[extension] ?? null) : null;
}

/** The extensions accepted, for the file picker. */
export const ACCEPTED_RECORDING_EXTENSIONS = Object.keys(RECORDINGS).map(
  (extension) => `.${extension}`,
);

/** About ten minutes of sound per call to the AI. */
export const TRANSCRIBE_CHUNK_S = 600;

/** The most a chunk may weigh: ten minutes at 320 kbit/s, far more than a course's sound. */
export const TRANSCRIBE_MAX_BYTES = 24 * 1024 * 1024;

/** The longest chunk the Worker takes, a little more than TRANSCRIBE_CHUNK_S. */
export const TRANSCRIBE_MAX_S = 660;

export const TRANSCRIBE_MIME_TYPES = ['audio/aac', 'audio/mpeg'] as const;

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
