import { createGeminiProvider } from './ai/gemini';
import { handleRequest, type Deps } from './app';
import { verifySupabaseToken } from './auth';
import type { Env } from './env';

const deps: Deps = {
  verifyToken: verifySupabaseToken,
  createAi: (config) =>
    createGeminiProvider({ apiKey: config.GEMINI_API_KEY, model: config.GEMINI_MODEL }),
};

export default {
  fetch(request, env) {
    return handleRequest(request, env, deps);
  },
} satisfies ExportedHandler<Env>;
