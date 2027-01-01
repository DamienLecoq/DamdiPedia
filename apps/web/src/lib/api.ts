import {
  aiTestResponseSchema,
  API_ROUTES,
  apiErrorBodySchema,
  coachPathResponseSchema,
  entryAiResponseSchema,
  githubAccountSchema,
  githubPreviewSchema,
  librarianFileResponseSchema,
  meaningSearchResponseSchema,
  memoryEventSchema,
  setupProposalSchema,
  setupQuestionsResponseSchema,
  typeContentsResponseSchema,
  type TypeContentsResponse,
  sourcePathSchema,
  trainingCorrectResponseSchema,
  trainingGenerateResponseSchema,
  transcribeResponseSchema,
  TRANSCRIBE_TOPIC_MAX,
  youtubePlaylistSchema,
  youtubeVideosSchema,
  type AiTestResponse,
  type GithubAccount,
  type GithubPreview,
  type MeaningHit,
  type MeaningSearchRequest,
  type TranscribeVideoRequest,
  type TrainingCorrectRequest,
  type TrainingCorrectResponse,
  type TrainingGenerateRequest,
  type TrainingGenerateResponse,
  type YoutubeVideo,
  type YoutubeVideosRequest,
  type CoachPathRequest,
  type CoachPathResponse,
  type EntryAiRequest,
  type EntryAiResponse,
  type LibrarianFileRequest,
  type LibrarianFileResponse,
  type MemoryAskRequest,
  type MemoryEvent,
  type MemoryMode,
  type SetupProposal,
  type SetupProposalRequest,
  type SetupQuestionsRequest,
  type SetupQuestionsResponse,
  type SourcePath,
  type SourcePathRequest,
  type TranscribeResponse,
  type WebEnv,
  type YoutubePlaylist,
  type YoutubePlaylistRequest,
} from '@damdipedia/shared';
import { apiErrorsText } from '../texts/errors';
import { localMoment } from './dates';
import type { AppSupabaseClient } from './supabase';

export class ApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

export interface TranscribeChunk {
  bytes: Uint8Array<ArrayBuffer>;
  mimeType: string;
  startS: number;
  durationS: number;
  /** The language the first chunk was found in, to keep the next ones in it. */
  language: string | null;
  /** The title of the course's fiche: the AI writes its terms right. */
  topic: string | null;
}

/**
 * An action of the user run by the Memory (step 7): on an entry, or on a space over the last days;
 * what it gives, and its name.
 */
export type MemoryActionTarget = Pick<
  MemoryAskRequest,
  'entry_id' | 'space_id' | 'period_days' | 'output' | 'action_name'
>;

export interface ApiClient {
  aiTest(): Promise<AiTestResponse>;
  /**
   * Files a saved capture with the AI (spec 6.1): the Worker creates the session and stores the
   * proposals to review. `spaceHint`: the space used last time, if the text does not say.
   */
  fileWithAi(captureId: string, spaceHint: string | null): Promise<LibrarianFileResponse>;
  /** Guided space creation (spec 6.2): the questions about a new space. */
  setupQuestions(request: SetupQuestionsRequest): Promise<SetupQuestionsResponse>;
  /** Guided space creation: the types proposed from the answers. Nothing is created. */
  setupProposal(request: SetupProposalRequest): Promise<SetupProposal>;
  /** "Proposer" in the type editor (spec 10.4): what a type lacks, fields and blocks together. */
  typeContents(typeId: string): Promise<TypeContentsResponse>;
  /**
   * Étoffer (spec 6.5): the AI proposes values for the empty fields and links, from the base only.
   * What the settings let it do alone is applied at once; the rest waits for the review.
   */
  enrichEntry(entryId: string): Promise<EntryAiResponse>;
  /** Rewrites the content of an entry cleanly (spec 6.5), the original kept beside it. */
  rewriteEntry(entryId: string): Promise<EntryAiResponse>;
  /** The Coach's path for a skill (spec 6.4, mode base_general). Nothing is stored. */
  coachPath(skillId: string): Promise<CoachPathResponse>;
  /**
   * The Memory (spec 6.3, 8.6): a question on the base. `onEvent` gets the steps and the sources
   * as they come, then the answer; a failure, sent by the Worker or not, is thrown as an ApiError.
   */
  askMemory(
    question: string,
    mode: MemoryMode,
    onEvent: (event: MemoryEvent) => void,
    signal?: AbortSignal,
    /** For an action of the user, `question` being its instruction: what it runs on, and gives. */
    action?: MemoryActionTarget,
  ): Promise<void>;
  /** Reads a YouTube playlist (spec 8.8): its title and videos, in order. Nothing is stored. */
  youtubePlaylist(url: string): Promise<YoutubePlaylist>;
  /**
   * Gives DamdiPedia a GitHub token (step 10): GitHub says whose it is, then the Worker keeps it
   * encrypted, in place of the one before. Fails with `github_token_rejected` if GitHub refuses it.
   */
  saveGithubToken(token: string): Promise<GithubAccount>;
  /**
   * A repo read by the Worker with the user's GitHub token, private repos too. Nothing is stored.
   * Fails with `github_token_rejected` when GitHub no longer accepts the token.
   */
  githubRepo(ref: string): Promise<GithubPreview>;
  /**
   * The entries close in meaning to what is searched (step 11), closest first: none when Gemini
   * does not answer. Their prints are made again first for the entries changed since.
   */
  searchMeaning(request: MeaningSearchRequest): Promise<MeaningHit[]>;
  /** A path of skills built from a source: a playlist or files read. Nothing is stored. */
  sourcePath(request: SourcePathRequest): Promise<SourcePath>;
  /**
   * The transcript of a chunk of a recording (spec 8.8): its sound, cut by the app, and where it
   * starts. Nothing is stored: the segments come back timed from the start of the recording.
   */
  transcribe(chunk: TranscribeChunk): Promise<TranscribeResponse>;
  /**
   * YouTube videos (at most 50): their title, length, and whether the AI can watch them. A video
   * not found is left out. Nothing is stored.
   */
  youtubeVideos(ids: string[]): Promise<YoutubeVideo[]>;
  /**
   * The transcript of a stretch of a public YouTube video, which the AI watches from its link.
   * Nothing is stored: the segments come back timed from the start of the video.
   */
  transcribeVideo(request: TranscribeVideoRequest): Promise<TranscribeResponse>;
  /**
   * A training written by the AI (spec 6.6), in one call: nothing is stored, the app starts it
   * with the exercises given.
   */
  generateTraining(
    request: Omit<TrainingGenerateRequest, 'now'>,
  ): Promise<TrainingGenerateResponse>;
  /**
   * The answers of a training waiting for the AI, corrected in one call, with the photos of those
   * written on paper (spec 8.10). Nothing is stored: the app keeps the corrections.
   */
  correctTraining(request: TrainingCorrectRequest): Promise<TrainingCorrectResponse>;
}

/**
 * How long the screen waits for the Worker. The Worker gives up on the AI before that (90 s a
 * call): this only guards against a Worker that never answers, so the screen never spins forever.
 */
const TIMEOUT_MS = 180_000;
/** A stretch of a video: several models may take their few minutes in turn. */
const VIDEO_TIMEOUT_MS = 720_000;

/** Calls the `api` Worker with the user's Supabase access token. */
export function createApiClient(env: WebEnv, supabase: AppSupabaseClient): ApiClient {
  async function accessToken(): Promise<string> {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new ApiError('unauthorized', apiErrorsText.signInRequired);
    return token;
  }

  async function failure(response: Response): Promise<ApiError> {
    const parsed = apiErrorBodySchema.safeParse(await response.json().catch(() => null));
    if (parsed.success) return new ApiError(parsed.data.error.code, parsed.data.error.message);
    return new ApiError('unknown', apiErrorsText.unexpected(response.status));
  }

  /** `body` is sent as JSON, unless it is a Blob, sent as it is with its own type. */
  async function post(path: string, body?: unknown, timeoutMs = TIMEOUT_MS): Promise<unknown> {
    const token = await accessToken();
    const raw = body instanceof Blob;

    const signal = AbortSignal.timeout(timeoutMs);
    let response: Response;
    let answer: unknown;
    try {
      response = await fetch(`${env.VITE_API_URL}${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'Content-Type': raw ? body.type : 'application/json' }),
        },
        ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body) }),
        signal,
      });
      answer = await response.json().catch(() => {
        if (signal.aborted) throw signal.reason;
        return null;
      });
    } catch {
      if (signal.aborted) throw new ApiError('ai_busy', apiErrorsText.timeout);
      throw new ApiError('network', apiErrorsText.network);
    }

    // An answer awaited for long has left with its status: only its body tells an error.
    const failed = apiErrorBodySchema.safeParse(answer);
    if (failed.success) throw new ApiError(failed.data.error.code, failed.data.error.message);
    if (!response.ok) throw new ApiError('unknown', apiErrorsText.unexpected(response.status));
    return answer;
  }

  /** Reads the Memory's answer, one event per line, until the answer or an error. */
  async function readEvents(
    response: Response,
    onEvent: (event: MemoryEvent) => void,
  ): Promise<void> {
    const reader = response.body?.getReader();
    if (!reader) throw new ApiError('network', apiErrorsText.network);
    const decoder = new TextDecoder();
    let buffer = '';
    const handle = (line: string): boolean => {
      if (line.trim() === '') return false;
      const parsed = memoryEventSchema.safeParse(JSON.parse(line));
      // Of a Worker newer than this app, not updated yet: the answer reads without it.
      if (!parsed.success) return false;
      const event = parsed.data;
      if (event.type === 'error') throw new ApiError(event.code, event.message);
      onEvent(event);
      return event.type === 'answer';
    };
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split('\n');
      buffer = done ? '' : (lines.pop() ?? '');
      for (const line of lines) {
        if (handle(line)) return;
      }
      if (done) throw new ApiError('network', apiErrorsText.network);
    }
  }

  return {
    async aiTest() {
      return aiTestResponseSchema.parse(await post(API_ROUTES.aiTest));
    },

    async fileWithAi(captureId, spaceHint) {
      const request: LibrarianFileRequest = {
        capture_id: captureId,
        now: localMoment(),
        space_hint: spaceHint,
      };
      return librarianFileResponseSchema.parse(await post(API_ROUTES.librarianFile, request));
    },

    async setupQuestions(request) {
      return setupQuestionsResponseSchema.parse(await post(API_ROUTES.setupQuestions, request));
    },

    async setupProposal(request) {
      return setupProposalSchema.parse(await post(API_ROUTES.setupProposal, request));
    },

    async typeContents(typeId) {
      return typeContentsResponseSchema.parse(
        await post(API_ROUTES.typeContents, { type_id: typeId }),
      );
    },

    async enrichEntry(entryId) {
      const request: EntryAiRequest = { entry_id: entryId, now: localMoment() };
      return entryAiResponseSchema.parse(await post(API_ROUTES.enrichEntry, request));
    },

    async rewriteEntry(entryId) {
      const request: EntryAiRequest = { entry_id: entryId, now: localMoment() };
      return entryAiResponseSchema.parse(await post(API_ROUTES.rewriteEntry, request));
    },

    async coachPath(skillId) {
      const request: CoachPathRequest = { skill_id: skillId, now: localMoment() };
      return coachPathResponseSchema.parse(await post(API_ROUTES.coachPath, request));
    },

    async youtubePlaylist(url) {
      const request: YoutubePlaylistRequest = { url };
      return youtubePlaylistSchema.parse(await post(API_ROUTES.youtubePlaylist, request));
    },

    async saveGithubToken(token) {
      return githubAccountSchema.parse(await post(API_ROUTES.githubToken, { token }));
    },

    async githubRepo(ref) {
      return githubPreviewSchema.parse(await post(API_ROUTES.githubRepo, { ref }));
    },

    async searchMeaning(request) {
      return meaningSearchResponseSchema.parse(await post(API_ROUTES.searchMeaning, request))
        .results;
    },

    async sourcePath(request) {
      return sourcePathSchema.parse(await post(API_ROUTES.sourcePath, request));
    },

    async transcribe({ bytes, mimeType, startS, durationS, language, topic }) {
      const query = new URLSearchParams({
        start: String(startS),
        duration: String(durationS),
        ...(language ? { language } : {}),
        ...(topic ? { topic: topic.slice(0, TRANSCRIBE_TOPIC_MAX) } : {}),
      });
      return transcribeResponseSchema.parse(
        await post(
          `${API_ROUTES.transcribe}?${query.toString()}`,
          new Blob([bytes], { type: mimeType }),
        ),
      );
    },

    async youtubeVideos(ids) {
      const request: YoutubeVideosRequest = { ids };
      return youtubeVideosSchema.parse(await post(API_ROUTES.youtubeVideos, request)).videos;
    },

    async transcribeVideo(request) {
      return transcribeResponseSchema.parse(
        await post(API_ROUTES.transcribeVideo, request, VIDEO_TIMEOUT_MS),
      );
    },

    async generateTraining(input) {
      const request: TrainingGenerateRequest = { ...input, now: localMoment() };
      return trainingGenerateResponseSchema.parse(await post(API_ROUTES.trainingGenerate, request));
    },

    async correctTraining(request) {
      return trainingCorrectResponseSchema.parse(await post(API_ROUTES.trainingCorrect, request));
    },

    async askMemory(question, mode, onEvent, signal, action) {
      const token = await accessToken();
      const request: MemoryAskRequest = {
        question,
        mode,
        ...action,
        day_sources: true,
        now: localMoment(),
      };
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      const both = signal ? AbortSignal.any([signal, timeout]) : timeout;
      try {
        const response = await fetch(`${env.VITE_API_URL}${API_ROUTES.memoryAsk}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(request),
          signal: both,
        });
        if (!response.ok) throw await failure(response);
        await readEvents(response, onEvent);
      } catch (error) {
        if (signal?.aborted) throw signal.reason;
        if (timeout.aborted) throw new ApiError('ai_busy', apiErrorsText.timeout);
        if (error instanceof ApiError) throw error;
        throw new ApiError('network', apiErrorsText.network);
      }
    },
  };
}
