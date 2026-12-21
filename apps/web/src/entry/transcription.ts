import {
  audioChunkCount,
  audioChunks,
  Mp4AudioError,
  readMp4Audio,
  recordingKind,
  TRANSCRIBE_CHUNK_S,
  TRANSCRIBE_MAX_BYTES,
  type ByteSource,
  type Mp4Audio,
} from '@damdipedia/shared';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';
import { queryKeys } from '@/data/queries';
import type { Repo, Transcript } from '@/data/repo';
import { ApiError, type ApiClient } from '@/lib/api';
import { useServices } from '@/services';
import { describeError } from '@/texts/errors';
import { transcriptsText } from '@/texts/transcripts';

/**
 * Transcribing recordings (spec 8.8): the sound is read from the file in the browser, cut in
 * chunks of about ten minutes, and each chunk is sent to the api Worker, then saved. One recording
 * at a time, for the whole tab: it goes on when the entry is left, and stops when the tab closes.
 * What is saved stays; picking the same file again goes on from there.
 */

export type TranscriptionJob =
  | { status: 'waiting' | 'running'; done: number; total: number }
  | { status: 'failed'; done: number; total: number; problem: string };

interface Job {
  transcriptId: string;
  entryId: string;
  file: File;
  audio: Mp4Audio;
  /** How far what is saved goes, and the language heard: where to go on from. */
  savedS: number;
  language: string | null;
  state: TranscriptionJob;
  /** The transcript was deleted meanwhile. */
  dropped?: boolean;
}

/** A problem met before a transcript exists: the file is not a recording the app can read. */
export interface TranscriptionNotice {
  key: string;
  entryId: string;
  text: string;
}

const jobs = new Map<string, Job>();
let notices: TranscriptionNotice[] = [];
let snapshot = { jobs: new Map<string, TranscriptionJob>(), notices };
const listeners = new Set<() => void>();
let queue: Promise<void> = Promise.resolve();

function changed() {
  snapshot = {
    jobs: new Map([...jobs].map(([id, job]) => [id, job.state])),
    notices,
  };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setState(job: Job, state: TranscriptionJob) {
  job.state = state;
  changed();
}

function notify(entryId: string, text: string) {
  notices = [...notices, { key: crypto.randomUUID(), entryId, text }];
  changed();
}

/** The file, read piece by piece: a long video is never loaded whole. */
function blobSource(blob: Blob): ByteSource {
  return {
    size: blob.size,
    read: async (offset, length) =>
      new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer()),
  };
}

/**
 * The length of a chunk: ten minutes, unless that weighs more than the Worker takes (a sound kept
 * at a very high quality); always the same for a file, so a transcript goes on where it stopped.
 */
export function chunkSecondsFor(audio: Mp4Audio): number {
  const bytes = audio.frames.sizes.reduce((total, size) => total + size, 0);
  const perSecond = audio.durationS > 0 ? bytes / audio.durationS : 0;
  const most = (TRANSCRIBE_MAX_BYTES * 0.9) / Math.max(perSecond, 1);
  if (most >= TRANSCRIBE_CHUNK_S) return TRANSCRIBE_CHUNK_S;
  return Math.max(60, Math.floor(most / 60) * 60);
}

/** The chunks already saved, from how far the transcript goes. */
function chunksDone(doneS: number, chunkS: number): number {
  return Math.floor((doneS + 0.5) / chunkS);
}

async function readAudio(file: File): Promise<Mp4Audio | string> {
  try {
    const audio = await readMp4Audio(blobSource(file));
    return audio.durationS > 0 ? audio : transcriptsText.noSound(file.name);
  } catch (error) {
    if (error instanceof Mp4AudioError) {
      if (error.code === 'no_audio') return transcriptsText.noSound(file.name);
      if (error.code === 'unsupported_audio') return transcriptsText.unsupported(file.name);
    }
    return transcriptsText.unreadable(file.name);
  }
}

interface Deps {
  repo: Repo;
  api: ApiClient;
  queryClient: QueryClient;
}

/** A chunk was saved: the list, the lines (when open) and the search follow. */
function refresh({ queryClient }: Deps, entryId: string, transcriptId?: string) {
  return Promise.all([
    ...(transcriptId
      ? [queryClient.invalidateQueries({ queryKey: queryKeys.transcriptLines(transcriptId) })]
      : []),
    queryClient.invalidateQueries({ queryKey: queryKeys.transcripts(entryId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSearch }),
  ]);
}

async function run(deps: Deps, job: Job) {
  if (job.dropped) return;
  const { repo, api } = deps;
  const chunkS = chunkSecondsFor(job.audio);
  const total = audioChunkCount(job.audio, chunkS);
  let done = Math.min(chunksDone(job.savedS, chunkS), total);
  setState(job, { status: 'running', done, total });
  try {
    for await (const chunk of audioChunks(blobSource(job.file), job.audio, chunkS, done)) {
      const language = job.language;
      const answer = await api.transcribe({
        bytes: chunk.bytes,
        mimeType: job.audio.mimeType,
        startS: chunk.startS,
        durationS: chunk.durationS,
        language,
      });
      if (job.dropped) return;
      const last = chunk.index === total - 1;
      const doneS = last ? job.audio.durationS : chunk.startS + chunk.durationS;
      await repo.saveTranscriptPart(job.transcriptId, {
        fromS: chunk.startS,
        segments: answer.segments,
        doneS,
        last,
        language: language ?? answer.language,
      });
      job.savedS = doneS;
      job.language = language ?? answer.language;
      done = chunk.index + 1;
      setState(job, { status: 'running', done, total });
      void refresh(deps, job.entryId, job.transcriptId);
    }
    jobs.delete(job.transcriptId);
    changed();
  } catch (error) {
    if (job.dropped) return;
    const problem = error instanceof ApiError ? error.message : describeError(error);
    setState(job, { status: 'failed', done, total, problem });
  } finally {
    void refresh(deps, job.entryId);
  }
}

function enqueue(deps: Deps, job: Job) {
  jobs.set(job.transcriptId, job);
  const chunkS = chunkSecondsFor(job.audio);
  const total = audioChunkCount(job.audio, chunkS);
  setState(job, {
    status: 'waiting',
    done: Math.min(chunksDone(job.savedS, chunkS), total),
    total,
  });
  queue = queue.then(() => run(deps, job));
}

/** The transcript is deleted: its transcription stops after the chunk being sent. */
export function dropTranscription(transcriptId: string) {
  const job = jobs.get(transcriptId);
  if (!job) return;
  job.dropped = true;
  jobs.delete(transcriptId);
  changed();
}

export interface Transcription {
  /** Recordings dropped or picked: each gets a transcript, done one after the other. */
  start: (entryId: string, files: File[]) => Promise<void>;
  /** The same recording picked again: the transcript goes on where it stopped. */
  resume: (transcript: Transcript, file: File) => Promise<void>;
  /** A chunk failed: the recording is still at hand, it is tried again from there. */
  retry: (transcriptId: string) => void;
  dismiss: (key: string) => void;
}

export function useTranscription(): Transcription {
  const { repo, api } = useServices();
  const queryClient = useQueryClient();
  const deps = { repo, api, queryClient };

  return {
    async start(entryId, files) {
      for (const file of files) {
        const kind = recordingKind(file.name);
        if (!kind) continue;
        const audio = await readAudio(file);
        if (typeof audio === 'string') {
          notify(entryId, audio);
          continue;
        }
        try {
          const transcript = await repo.startTranscript({
            entryId,
            name: file.name,
            kind,
            durationS: audio.durationS,
          });
          enqueue(deps, {
            transcriptId: transcript.id,
            entryId,
            file,
            audio,
            savedS: 0,
            language: null,
            state: idle,
          });
          void refresh(deps, entryId);
        } catch (error) {
          notify(entryId, `${transcriptsText.startFailed(file.name)} ${describeError(error)}`);
        }
      }
    },

    async resume(transcript, file) {
      const audio = await readAudio(file);
      if (typeof audio === 'string') {
        notify(transcript.entry_id, audio);
        return;
      }
      if (Math.abs(audio.durationS - transcript.duration_s) > 2) {
        notify(
          transcript.entry_id,
          transcriptsText.notTheSame(transcript.duration_s, audio.durationS),
        );
        return;
      }
      if (jobs.get(transcript.id)?.state.status === 'running') return;
      enqueue(deps, {
        transcriptId: transcript.id,
        entryId: transcript.entry_id,
        file,
        audio,
        savedS: transcript.done_s,
        language: transcript.language,
        state: idle,
      });
    },

    retry(transcriptId) {
      const job = jobs.get(transcriptId);
      if (!job || job.state.status !== 'failed') return;
      enqueue(deps, job);
    },

    dismiss(key) {
      notices = notices.filter((notice) => notice.key !== key);
      changed();
    },
  };
}

const idle: TranscriptionJob = { status: 'waiting', done: 0, total: 0 };

/** Where the transcriptions of this tab are, by transcript id, and the problems of an entry. */
export function useTranscriptionJobs(entryId: string): {
  jobs: ReadonlyMap<string, TranscriptionJob>;
  notices: TranscriptionNotice[];
} {
  const state = useSyncExternalStore(subscribe, () => snapshot);
  return {
    jobs: state.jobs,
    notices: state.notices.filter((notice) => notice.entryId === entryId),
  };
}

/** Closing the tab stops a transcription: the browser asks first. */
export function useTranscriptionGuard() {
  const state = useSyncExternalStore(subscribe, () => snapshot);
  const busy = [...state.jobs.values()].some((job) => job.status !== 'failed');
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);
}

/** For the tests: forgets every transcription. */
export function resetTranscriptions() {
  for (const job of jobs.values()) job.dropped = true;
  jobs.clear();
  notices = [];
  queue = Promise.resolve();
  changed();
}
