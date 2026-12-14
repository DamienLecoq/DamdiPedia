import { describe } from 'vitest';
import { createMemoryRepo } from '../src/data/memory-repo';
import { repoContract } from './repo-contract';

describe('memory repo', () => {
  repoContract(() => {
    const repo = createMemoryRepo({ systemTypes: true });
    return Promise.resolve({
      repo,
      fileWithAi: (input) => repo.fileCaptureWithAi(input),
      storeEntryProposals: (input) => repo.storeEntryProposals(input),
    });
  });
});
