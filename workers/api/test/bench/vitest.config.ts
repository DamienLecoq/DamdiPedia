import { defineConfig } from 'vitest/config';

// The model benchmark against the real AI: run by hand (`npm run bench`), or by the "Model
// benchmark" workflow, never by `npm test`. One long test: it paces its calls to the free quotas,
// and writes each result as soon as it has it.
export default defineConfig({
  test: {
    include: ['test/bench/**/*.run.ts'],
    testTimeout: 3 * 60 * 60 * 1000,
  },
});
