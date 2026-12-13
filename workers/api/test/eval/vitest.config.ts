import { defineConfig } from 'vitest/config';

// Evaluations against the real AI: run on demand (`npm run eval:librarian`), never by `npm test`.
export default defineConfig({
  test: {
    include: ['test/eval/**/*.eval.ts'],
    testTimeout: 120_000,
  },
});
