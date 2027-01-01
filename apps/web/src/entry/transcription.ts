import {
  audioChunkCount,
  audioChunks,
  followLines,
  Mp4AudioError,
  readMp4Audio,
  recordingKind,
  TRANSCRIBE_CHUNK_S,
  videoStretches,
  videoStretchesDone,
  YOUTUBE_VIDEOS_MAX,
  type ByteSource,
  type Mp4Audio,
  type SaidMove,
  type TranscribeResponse,
  type YoutubeVideo,
} from '@damdipedia/shared';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';
import { queryKeys } from '@/data/queries';
import type { EntryDetail, Repo, Transcript } from '@/data/repo';
import { ApiError, type ApiClient } from '@/lib/api';
import { useServices } from '@/services';
import { describeError } from '@/texts/errors';
import { transcriptsText } from '@/texts/transcripts';
import { SoundError, toWav } from './to-wav';

/**
 * Transcribing recordings (spec 8.8): the sound is read from the file in the browser, cut in
 * chunks of about ten minutes, and each chunk is sent to the api Worker, then saved. One recording
 * at a time, for the whole tab: it goes on when the entry is left, and stops when the tab closes.
 * What is saved stays; picking the same file again goes on from there.
 *
 * A public YouTube video (lot added to step 4) is watched by the AI from its link, ten minutes at a
 * time, in the same queue: nothing is read in the browser, and it goes on without a file. It can be
 * watched again, by the models that tell the times right only: the transcript there stays until the
 * new one is whole, and what led to its moments follows.
 */

export type TranscriptionJob = {
  done: number;
  total: number;
  /** Made again: the transcript there stays until the new one is whole. */
  again?: true;
} & ({ status: 'waiting' | 'running' } | { status: 'failed'; problem: string });

/** What is transcribed: a recording picked on the device, or a YouTube video. */
type JobSource =
  | { kind: 'file'; file: File; audio: Mp4Audio }
  | { kind: 'youtube'; videoId: string; durationS: number };

interface Job {
  transcriptId: string;
  entryId: string;
  source: JobSource;
  /** The topic of the course when its entry is not at hand: the video's title. */
  topic: string | null;
  /** How far what is saved goes, and the language heard: where to go on from. */
  savedS: number;
  language: string | null;
  /** The video is watched again from its beginning: its pieces wait here until the last one. */
  again?: TranscribeResponse[];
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
/** Where the lines of the transcripts made again in this tab went: a moment shown follows its own. */
let moves: ReadonlyMap<string, SaidMove[]> = new Map();
let snapshot = { jobs: new Map<string, TranscriptionJob>(), notices, moves };
const listeners = new Set<() => void>();
let queue: Promise<void> = Promise.resolve();
/**
 * The AI's quota of the day is spent: the transcriptions waiting fail at once with this problem,
 * without a call, until the person tries again.
 */
let spent: string | null = null;
/** How long to wait before sending a chunk again when the AI had too many calls in the minute. */
const BUSY_WAIT_MS = 60_000;

function changed() {
  snapshot = {
    jobs: new Map([...jobs].map(([id, job]) => [id, job.state])),
    notices,
    moves,
  };
  for (const listener of listeners) listener();
}

const getSnapshot = () => snapshot;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setState(job: Job, state: TranscriptionJob) {
  job.state = job.again ? { ...state, again: true } : state;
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

const lengthOf = (lines: readonly { text: string }[]) =>
  lines.reduce((sum, { text }) => sum + text.length, 0);

/**
 * The transcript made again takes the place of the old one, and the things to know and the
 * exercises that led to its moments follow. Much shorter, it stopped on the way: the old one stays.
 */
async function replace(deps: Deps, job: Job, parts: TranscribeResponse[]) {
  const { repo, queryClient } = deps;
  const lines = { queryKey: queryKeys.transcriptLines(job.transcriptId) };
  const before = await repo.transcriptLines(job.transcriptId);
  const segments = parts.flatMap((part) => part.segments);
  if (lengthOf(segments) < lengthOf(before) / 2) {
    job.again = [];
    job.savedS = 0;
    throw new ApiError('ai_error', transcriptsText.againShort);
  }
  const went = followLines(before, segments);
  await repo.replaceTranscript(job.transcriptId, {
    segments,
    language: job.language,
    exactTimes: parts.every((part) => part.exact_times === true),
    moves: went,
  });
  void Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.allSkillItems }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allTrainings }),
  ]);
  // The screen takes the new lines and where the old ones went together: the sentence shown stays.
  await refresh(deps, job.entryId);
  await queryClient.invalidateQueries(lines);
  moves = new Map([...moves, [job.transcriptId, went]]);
}

/** A piece of the recording or of the video, sent to the Worker and saved where it starts. */
interface Piece {
  index: number;
  startS: number;
  /** Where the transcript goes once it is saved. */
  endS: number;
  transcribe: (language: string | null, topic: string | null) => Promise<TranscribeResponse>;
}

/** How many pieces the job has, and how many are saved. */
function progressOf(job: Job): { done: number; total: number } {
  if (job.source.kind === 'youtube') {
    const stretches = videoStretches(job.source.durationS);
    return { done: videoStretchesDone(stretches, job.savedS), total: stretches.length };
  }
  const total = audioChunkCount(job.source.audio, TRANSCRIBE_CHUNK_S);
  return { done: Math.min(chunksDone(job.savedS, TRANSCRIBE_CHUNK_S), total), total };
}

/** The pieces left to transcribe, one after the other. */
async function* piecesOf({ api }: Deps, job: Job, from: number): AsyncGenerator<Piece> {
  const { source } = job;
  if (source.kind === 'youtube') {
    for (const stretch of videoStretches(source.durationS).slice(from)) {
      yield {
        index: stretch.index,
        startS: stretch.startS,
        endS: Math.min(stretch.endS, source.durationS),
        transcribe: (language, topic) =>
          api.transcribeVideo({
            video_id: source.videoId,
            start_s: stretch.startS,
            end_s: stretch.endS,
            language,
            topic,
            ...(job.again ? { exact_only: true } : {}),
          }),
      };
    }
    return;
  }
  for await (const chunk of audioChunks(
    blobSource(source.file),
    source.audio,
    TRANSCRIBE_CHUNK_S,
    from,
  )) {
    yield {
      index: chunk.index,
      startS: chunk.startS,
      endS: chunk.startS + chunk.durationS,
      transcribe: async (language, topic) =>
        api.transcribe({
          bytes: await toWav(chunk.bytes),
          mimeType: 'audio/wav',
          startS: chunk.startS,
          durationS: chunk.durationS,
          language,
          topic,
        }),
    };
  }
}

function durationOf(source: JobSource): number {
  return source.kind === 'youtube' ? source.durationS : source.audio.durationS;
}

/** Too many calls to the AI in the minute: the same piece is sent again once, a minute later. */
async function patiently<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'rate_limited') throw error;
    await new Promise((resolve) => setTimeout(resolve, BUSY_WAIT_MS));
    return call();
  }
}

async function run(deps: Deps, job: Job) {
  if (job.dropped) return;
  const { repo } = deps;
  const progress = progressOf(job);
  const { total } = progress;
  let { done } = progress;
  if (spent !== null) {
    setState(job, { status: 'failed', done, total, problem: spent });
    return;
  }
  setState(job, { status: 'running', done, total });
  try {
    for await (const piece of piecesOf(deps, job, done)) {
      const language = job.language;
      const topic = topicOf(deps, job.entryId) ?? job.topic;
      const answer = await patiently(() => piece.transcribe(language, topic));
      if (job.dropped) return;
      const last = piece.index === total - 1;
      const doneS = last ? durationOf(job.source) : piece.endS;
      job.language = language ?? answer.language;
      if (job.again) {
        job.again[piece.index] = answer;
        if (last) await replace(deps, job, job.again);
      } else {
        await repo.saveTranscriptPart(job.transcriptId, {
          fromS: piece.startS,
          segments: answer.segments,
          doneS,
          last,
          language: job.language,
          exactTimes: answer.exact_times,
        });
        void refresh(deps, job.entryId, job.transcriptId);
      }
      job.savedS = doneS;
      done = piece.index + 1;
      setState(job, { status: 'running', done, total });
    }
    jobs.delete(job.transcriptId);
    changed();
  } catch (error) {
    if (job.dropped) return;
    const problem =
      error instanceof ApiError
        ? error.message
        : error instanceof SoundError
          ? transcriptsText.notDecoded
          : describeError(error);
    // Out of calls for a video watched again, the precise models leave the app's own to the others.
    if (error instanceof ApiError && error.code === 'ai_quota' && !job.again) spent = problem;
    setState(job, { status: 'failed', ...progressOf(job), problem });
  } finally {
    void refresh(deps, job.entryId);
  }
}

/** The title of the entry, as the page read it: the topic of the course. */
function topicOf({ queryClient }: Deps, entryId: string): string | null {
  const entry = queryClient.getQueryData<EntryDetail | null>(queryKeys.entry(entryId));
  return entry?.title.trim() || null;
}

function enqueue(deps: Deps, job: Job) {
  jobs.set(job.transcriptId, job);
  setState(job, { status: 'waiting', ...progressOf(job) });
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

/** A YouTube video to transcribe on an entry. */
export interface VideoToTranscribe {
  entryId: string;
  videoId: string;
}

export interface Transcription {
  /** Recordings dropped or picked: each gets a transcript, done one after the other. */
  start: (entryId: string, files: File[]) => Promise<void>;
  /**
   * YouTube videos: each gets a transcript, in the same queue; one already transcribed on its
   * entry is left, one stopped goes on. Says how many were started, and what went wrong.
   */
  startVideos: (videos: VideoToTranscribe[]) => Promise<VideoStart>;
  /**
   * The transcript goes on where it stopped: from the same recording picked again, or, for a
   * YouTube video, from its link.
   */
  resume: (transcript: Transcript, file?: File) => Promise<void>;
  /** A YouTube video is watched again: its transcript gives way once the new one is whole. */
  again: (transcript: Transcript) => void;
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
      spent = null;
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
            source: { kind: 'file', file, audio },
            topic: null,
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

    startVideos: (videos) => startVideos(deps, videos),

    async resume(transcript, file) {
      spent = null;
      if (transcript.source_kind === 'youtube' && transcript.source_ref) {
        if (isBusy(transcript.id)) return;
        enqueue(deps, youtubeJob(transcript));
        return;
      }
      if (!file) return;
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
      if (isBusy(transcript.id)) return;
      enqueue(deps, {
        transcriptId: transcript.id,
        entryId: transcript.entry_id,
        source: { kind: 'file', file, audio },
        topic: null,
        savedS: transcript.done_s,
        language: transcript.language,
        state: idle,
      });
    },

    again(transcript) {
      if (!transcript.source_ref || isBusy(transcript.id)) return;
      spent = null;
      enqueue(deps, { ...youtubeJob(transcript), savedS: 0, again: [] });
    },

    retry(transcriptId) {
      const job = jobs.get(transcriptId);
      if (!job || job.state.status !== 'failed') return;
      spent = null;
      enqueue(deps, job);
    },

    dismiss(key) {
      notices = notices.filter((notice) => notice.key !== key);
      changed();
    },
  };
}

const idle: TranscriptionJob = { status: 'waiting', done: 0, total: 0 };

function isBusy(transcriptId: string): boolean {
  const status = jobs.get(transcriptId)?.state.status;
  return status === 'running' || status === 'waiting';
}

function youtubeJob(transcript: Transcript): Job {
  return {
    transcriptId: transcript.id,
    entryId: transcript.entry_id,
    source: {
      kind: 'youtube',
      videoId: transcript.source_ref ?? '',
      durationS: transcript.duration_s,
    },
    topic: transcript.name,
    savedS: transcript.done_s,
    language: transcript.language,
    state: idle,
  };
}

/** What starting YouTube videos did. */
export interface VideoStart {
  /** Transcriptions started or gone on with. */
  started: number;
  /** Videos already transcribed on their entry. */
  done: number;
  /** What went wrong, video by video or for all. */
  problems: string[];
}

async function startVideos(deps: Deps, videos: VideoToTranscribe[]): Promise<VideoStart> {
  spent = null;
  const { repo, api } = deps;
  const result: VideoStart = { started: 0, done: 0, problems: [] };
  const problem = (entryId: string, text: string) => {
    notify(entryId, text);
    result.problems.push(text);
  };

  // The transcripts of each entry: a video already there is gone on with, or left when done.
  const entryIds = [...new Set(videos.map((video) => video.entryId))];
  const existing = new Map<string, Transcript[]>();
  try {
    for (const entryId of entryIds) existing.set(entryId, await repo.listTranscripts(entryId));
  } catch (error) {
    result.problems.push(`${transcriptsText.videosFailed} ${describeError(error)}`);
    return result;
  }
  const fresh: VideoToTranscribe[] = [];
  for (const video of videos) {
    const found = existing
      .get(video.entryId)
      ?.find((transcript) => transcript.source_ref === video.videoId);
    if (!found) {
      if (
        !fresh.some((other) => other.entryId === video.entryId && other.videoId === video.videoId)
      ) {
        fresh.push(video);
      }
      continue;
    }
    if (found.status === 'done') {
      result.done += 1;
    } else if (!isBusy(found.id)) {
      enqueue(deps, youtubeJob(found));
      result.started += 1;
    }
  }

  // The others: their title and length first, 50 videos a call.
  const read = new Map<string, YoutubeVideo>();
  const ids = [...new Set(fresh.map((video) => video.videoId))];
  try {
    for (let index = 0; index < ids.length; index += YOUTUBE_VIDEOS_MAX) {
      for (const video of await api.youtubeVideos(ids.slice(index, index + YOUTUBE_VIDEOS_MAX))) {
        read.set(video.video_id, video);
      }
    }
  } catch (error) {
    const text = `${transcriptsText.videosFailed} ${error instanceof ApiError ? error.message : describeError(error)}`;
    for (const entryId of new Set(fresh.map((video) => video.entryId))) notify(entryId, text);
    result.problems.push(text);
    return result;
  }
  for (const { entryId, videoId } of fresh) {
    const video = read.get(videoId);
    if (!video) {
      problem(entryId, transcriptsText.videoNotFound(videoId));
      continue;
    }
    if (video.blocker) {
      problem(entryId, transcriptsText.videoBlocked(video.title, video.blocker));
      continue;
    }
    try {
      const transcript = await repo.startTranscript({
        entryId,
        name: video.title,
        kind: 'youtube',
        sourceRef: videoId,
        durationS: video.duration_s,
      });
      enqueue(deps, youtubeJob(transcript));
      result.started += 1;
      void refresh(deps, entryId);
    } catch (error) {
      problem(entryId, `${transcriptsText.startFailed(video.title)} ${describeError(error)}`);
    }
  }
  return result;
}

/**
 * Where the transcriptions of this tab are, by transcript id, where the lines of those made again
 * went, and the problems of an entry.
 */
export function useTranscriptionJobs(entryId: string): {
  jobs: ReadonlyMap<string, TranscriptionJob>;
  moves: ReadonlyMap<string, SaidMove[]>;
  notices: TranscriptionNotice[];
} {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return {
    jobs: state.jobs,
    moves: state.moves,
    notices: state.notices.filter((notice) => notice.entryId === entryId),
  };
}

/** Closing the tab stops a transcription: the browser asks first. */
export function useTranscriptionGuard() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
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
  moves = new Map();
  queue = Promise.resolve();
  spent = null;
  changed();
}
