import { createGeminiProvider } from './ai/gemini';
import { handleRequest, type Deps } from './app';
import { verifyMcpToken, verifySupabaseToken } from './auth';
import type { Env } from './env';
import { createGithubReader } from './github/repos';
import { createPlaylistReader } from './youtube/playlist';
import { createVideoReader } from './youtube/videos';
import { createSupabaseStore } from './librarian/store';

const deps: Deps = {
  verifyToken: verifySupabaseToken,
  verifyMcpToken,
  createAi: (config, options) =>
    createGeminiProvider({
      apiKey: config.GEMINI_API_KEY,
      model: config.GEMINI_MODEL,
      ...options,
    }),
  createStore: createSupabaseStore,
  newId: () => crypto.randomUUID(),
  repos: createGithubReader(),
  github: (input, init) => fetch(input, init),
  fetchPage: (url, init) => fetch(url, init),
  readPlaylist: createPlaylistReader(),
  readVideos: createVideoReader(),
};

export default {
  fetch(request, env) {
    return handleRequest(request, env, deps);
  },
} satisfies ExportedHandler<Env>;
