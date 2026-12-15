import { defineConfig } from 'vitest/config';

// Evaluations against the real AI: run on demand (`npm run eval:librarian`, `npm run eval:setup`,
// `npm run eval:entry`),
// never by `npm test`.
export default defineConfig({
  test: {
    include: ['test/eval/**/*.eval.ts'],
    testTimeout: 120_000,
    // One file after the other: once the quota of the day is used up, the next ones skip their calls.
    fileParallelism: false,
  },
});
