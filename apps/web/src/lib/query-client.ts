import { QueryClient } from '@tanstack/react-query';
import { CACHE_MAX_AGE_MS } from './offline-cache';

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      // What was read is kept (on this device too, step 9): it shows without a network.
      queries: { staleTime: 30_000, retry: 1, gcTime: CACHE_MAX_AGE_MS },
      mutations: { retry: false },
    },
  });
}
