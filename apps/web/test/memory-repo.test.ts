import { describe } from 'vitest';
import { createMemoryRepo } from '../src/data/memory-repo';
import { repoContract } from './repo-contract';

describe('memory repo', () => {
  repoContract(() => Promise.resolve({ repo: createMemoryRepo({ systemTypes: true }) }));
});
