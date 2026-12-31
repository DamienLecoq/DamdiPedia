import type { WebEnv } from '@damdipedia/shared';
import { onlineManager, QueryObserver, type QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RepoError } from '../src/data/repo';
import { createQueryClient } from '../src/lib/query-client';
import { followNetwork, isOnline } from '../src/pwa/online';

/** Whether the app has a network: what the browser says, and what the app finds out (step 13). */

const SERVER = 'https://base.example.test';
const REST = `${SERVER}/rest/v1/entries`;
const ENV = { VITE_SUPABASE_URL: SERVER, VITE_SUPABASE_PUBLISHABLE_KEY: 'key' } as WebEnv;

/** The network, played by the test: the server answers, or nothing does. */
let answers: boolean;
const calls: string[] = [];

beforeEach(() => {
  answers = true;
  calls.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    calls.push(url);
    if (init?.signal?.aborted) return Promise.reject(new DOMException('', 'AbortError'));
    return answers
      ? Promise.resolve(new Response('[]'))
      : Promise.reject(new TypeError('Failed to fetch'));
  });
});

afterEach(() => {
  // What still waits for the network stops with the test.
  onlineManager.setOnline(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The checks made of the server, among the requests. */
const checks = () => calls.filter((url) => url.endsWith('/auth/v1/health')).length;

describe('the network the app has', () => {
  it('starts from what the browser says, then hears the server come back', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    answers = false;
    followNetwork(ENV);
    expect(isOnline()).toBe(false);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(isOnline()).toBe(false);

    // A browser may be wrong, or late: the server that answers has the last word.
    answers = true;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(isOnline()).toBe(true);
    const asked = checks();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(checks()).toBe(asked);
  });

  it('goes when nothing answers, whatever the browser says, and comes back by itself', async () => {
    const request = followNetwork(ENV);
    answers = false;
    await expect(request(REST)).rejects.toThrow('Failed to fetch');
    // Asked once is not enough: a phone that wakes up takes a moment to find its network.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(isOnline()).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(isOnline()).toBe(false);

    answers = true;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(isOnline()).toBe(true);
    await expect(request(REST)).resolves.toBeInstanceOf(Response);
  });

  it('stays when only that request failed, or was given up', async () => {
    const request = followNetwork(ENV);
    answers = false;
    const failed = request(REST);
    await expect(failed).rejects.toThrow();
    answers = true;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(isOnline()).toBe(true);

    const asked = checks();
    await expect(request(REST, { signal: AbortSignal.abort() })).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(checks()).toBe(asked);
  });

  it('is not asked for while the app is hidden', async () => {
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    followNetwork(ENV);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(checks()).toBe(0);
    visible.mockReturnValue('visible');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(isOnline()).toBe(true);
  });
});

describe('what the screens read', () => {
  /** A screen that shows the spaces, read before on this device. */
  function screen(queryClient: QueryClient, read: () => Promise<string>) {
    queryClient.setQueryData(['spaces'], 'lu avant', { updatedAt: 1 });
    const observer = new QueryObserver(queryClient, { queryKey: ['spaces'], queryFn: read });
    const seen: { data: unknown; status: string }[] = [];
    const stop = observer.subscribe(({ data, status }) => seen.push({ data, status }));
    return { seen, stop, shown: () => observer.getCurrentResult() };
  }

  it('stays without a network, then is read again: an app opened on a plane', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    answers = false;
    const request = followNetwork(ENV);
    const queryClient = createQueryClient();
    queryClient.mount();
    const { seen, stop, shown } = screen(queryClient, async () => {
      await request(REST);
      return 'relu';
    });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).not.toContain(REST);
    expect(shown().data).toBe('lu avant');

    answers = true;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(shown().data).toBe('relu');
    expect(seen.every(({ status }) => status === 'success')).toBe(true);
    stop();
    queryClient.unmount();
  });

  it('stays when nothing answers, on a Wi-Fi without Internet', async () => {
    const request = followNetwork(ENV);
    answers = false;
    const queryClient = createQueryClient();
    queryClient.mount();
    const { seen, stop, shown } = screen(queryClient, async () => {
      await request(REST).catch(() => {
        throw new RepoError('network', 'Failed to fetch');
      });
      return 'relu';
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(isOnline()).toBe(false);
    expect(shown().data).toBe('lu avant');

    answers = true;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(shown().data).toBe('relu');
    expect(seen.every(({ status }) => status === 'success')).toBe(true);
    stop();
    queryClient.unmount();
  });

  it('leaves no error on a screen left while nothing answered', async () => {
    const request = followNetwork(ENV);
    answers = false;
    const queryClient = createQueryClient();
    queryClient.mount();
    const { stop } = screen(queryClient, async () => {
      await request(REST).catch(() => {
        throw new RepoError('network', 'Failed to fetch');
      });
      return 'relu';
    });
    await vi.advanceTimersByTimeAsync(20_000);
    stop();
    answers = true;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(isOnline()).toBe(true);
    // Opened again, it shows what it had at once, and reads it again.
    expect(queryClient.getQueryState(['spaces'])?.status).toBe('success');
    queryClient.unmount();
  });

  it('says it when the server answers but refuses', async () => {
    followNetwork(ENV);
    const queryClient = createQueryClient();
    queryClient.mount();
    const { stop, shown } = screen(queryClient, () =>
      Promise.reject(new RepoError('unknown', 'canceling statement')),
    );
    await vi.advanceTimersByTimeAsync(5_000);
    expect(shown().status).toBe('error');
    stop();
    queryClient.unmount();
  });
});
