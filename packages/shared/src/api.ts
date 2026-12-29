import { z } from 'zod';

/** Contract between the front and the `api` Worker. */
export const API_ROUTES = {
  health: '/health',
  aiTest: '/ai/test',
  librarianFile: '/librarian/file',
  setupQuestions: '/space-setup/questions',
  setupProposal: '/space-setup/proposal',
  typeContents: '/types/contents',
  enrichEntry: '/entry/enrich',
  rewriteEntry: '/entry/rewrite',
  coachPath: '/coach/path',
  memoryAsk: '/memory/ask',
  youtubePlaylist: '/youtube/playlist',
  sourcePath: '/sources/path',
  trainingGenerate: '/training/generate',
  trainingCorrect: '/training/correct',
  transcribe: '/transcribe',
  youtubeVideos: '/youtube/videos',
  transcribeVideo: '/transcribe/youtube',
  githubToken: '/github/token',
  githubRepo: '/github/repo',
  searchMeaning: '/search/meaning',
  // The stored files of the entries (R2, lot added on 2026-12-29).
  fileUpload: '/files/upload',
  fileContent: '/files/content',
  fileUrls: '/files/urls',
  fileSigned: '/files/signed',
  fileCleanup: '/files/cleanup',
  fileMove: '/files/move',
} as const;

export const API_ERROR_CODES = [
  'bad_request',
  'unauthorized',
  'forbidden_origin',
  'not_found',
  'method_not_allowed',
  'rate_limited',
  'ai_quota',
  'ai_error',
  'ai_busy',
  'config_missing',
  'server_error',
  'needs_a_space',
  'capture_filed',
  'capture_changed',
  'not_rewritable',
  'youtube_unavailable',
  'youtube_quota',
  'github_unavailable',
  'github_token_rejected',
  'too_large',
  'file_exists',
  'files_unavailable',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const apiErrorBodySchema = z.object({
  error: z.object({
    code: z.enum(API_ERROR_CODES),
    message: z.string(),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorBodySchema>;

export const aiTestResponseSchema = z.object({
  text: z.string(),
  model: z.string(),
});
export type AiTestResponse = z.infer<typeof aiTestResponseSchema>;
