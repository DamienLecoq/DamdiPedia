import { onlineManager, QueryClient } from '@tanstack/react-query';
import { repoErrorCode } from '@/data/repo';
import { CACHE_MAX_AGE_MS } from './offline-cache';

/** Without an answer, a read is tried again until the app knows whether it has a network. */
const NETWORK_RETRIES = 4;

export function createQueryClient(): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (failures, error) =>
          failures < (repoErrorCode(error) === 'network' ? NETWORK_RETRIES : 1),
        // What was read is kept (on this device too, step 9): it shows without a network.
        gcTime: CACHE_MAX_AGE_MS,
      },
      mutations: { retry: false },
    },
  });
  // The network just went: the reads under way are given up without an error, so what the screens
  // show stays, and they wait for the network instead.
  onlineManager.subscribe((online) => {
    if (!online) void queryClient.cancelQueries().then(() => queryClient.invalidateQueries());
  });
  return queryClient;
}
