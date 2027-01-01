import { defineConfig } from 'vitest/config';

// Evaluations against the real AI: run on demand (`npm run eval:librarian`, `npm run eval:setup`,
// `npm run eval:entry`, `npm run eval:coach`, `npm run eval:memory`),
// never by `npm test`.
export default defineConfig({
  test: {
    include: ['test/eval/**/*.eval.ts'],
    // Longer than one call to the Worker: two quick new attempts after a 503, then up to 90 s for
    // the last one. A slow Gemini then skips the evaluation instead of failing it. And a minute to
    // wait, now and then, when the calls of the minute are used up (real.ts).
    testTimeout: 300_000,
    // One file after the other: once the quota of the day is used up, the next ones skip their calls.
    fileParallelism: false,
  },
});
