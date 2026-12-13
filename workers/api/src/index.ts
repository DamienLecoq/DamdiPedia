import { createGeminiProvider } from './ai/gemini';
import { handleRequest, type Deps } from './app';
import { verifySupabaseToken } from './auth';
import type { Env } from './env';
import { createSupabaseStore } from './librarian/store';

const deps: Deps = {
  verifyToken: verifySupabaseToken,
  createAi: (config) =>
    createGeminiProvider({ apiKey: config.GEMINI_API_KEY, model: config.GEMINI_MODEL }),
  createStore: createSupabaseStore,
  newId: () => crypto.randomUUID(),
};

export default {
  fetch(request, env) {
    return handleRequest(request, env, deps);
  },
} satisfies ExportedHandler<Env>;
