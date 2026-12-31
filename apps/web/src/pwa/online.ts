import type { WebEnv } from '@damdipedia/shared';
import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

/** The server has this long to answer, twice, before the app calls itself offline. */
const ANSWER_MS = 5_000;
const SECOND_CHANCE_MS = 1_500;
/** How often it is asked again, until it answers. */
const AGAIN_MS = 5_000;

/**
 * Whether the app has a network: one answer for the whole app. The reads of the screens wait for
 * it too (TanStack Query): without a network nothing fails, what this device kept stays shown.
 */
export function isOnline(): boolean {
  return onlineManager.isOnline();
}

function subscribe(listener: () => void) {
  return onlineManager.subscribe(listener);
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, isOnline, () => true);
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Whether the server answers a request like the ones of the app: any answer will do. */
async function answers(env: WebEnv): Promise<boolean> {
  try {
    await fetch(`${env.VITE_SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY },
      cache: 'no-store',
      signal: AbortSignal.timeout(ANSWER_MS),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Follows the network from the opening of the app, and gives the `fetch` its requests to the
 * server go through. A browser calls itself online as soon as it has a Wi-Fi or a bar of signal,
 * even when nothing answers (a train, the Wi-Fi of a hotel): a request left without an answer is
 * checked, and the app goes offline by itself until the server answers again.
 */
export function followNetwork(env: WebEnv): typeof fetch {
  let checking = false;
  let waiting = false;

  /** A request got no answer: the network, or that request only? */
  async function check() {
    if (checking) return;
    checking = true;
    if (!(await answers(env))) {
      await pause(SECOND_CHANCE_MS);
      if (!(await answers(env))) onlineManager.setOnline(false);
    }
    checking = false;
  }

  /** Offline, whoever said it: the browser may tell first that the network is back. */
  async function waitForAnswer() {
    if (waiting) return;
    waiting = true;
    while (!isOnline()) {
      await pause(AGAIN_MS);
      const asks = !isOnline() && document.visibilityState !== 'hidden';
      if (asks && (await answers(env))) onlineManager.setOnline(true);
    }
    waiting = false;
  }

  onlineManager.subscribe((online) => {
    if (!online) void waitForAnswer();
  });
  // The library starts online whatever the browser says, and only hears about the changes: opened
  // on a plane, the app would read, fail, and show errors in place of what it kept.
  onlineManager.setOnline(navigator.onLine);

  return async (input, init) => {
    try {
      return await fetch(input, init);
    } catch (error) {
      const givenUp = error instanceof DOMException && error.name === 'AbortError';
      if (!givenUp && isOnline()) void check();
      throw error;
    }
  };
}
