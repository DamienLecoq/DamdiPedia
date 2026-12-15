import { useSyncExternalStore } from 'react';

/** The event Chrome and Edge send when the app can be installed (not in the DOM types). */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface PwaState {
  /** A new version is ready and waits for the person's go-ahead. */
  updateReady: boolean;
  /** The browser offers to install the app: `install()` opens its dialog. */
  canInstall: boolean;
  /** The app runs installed, in its own window. */
  installed: boolean;
}

let state: PwaState = { updateReady: false, canInstall: false, installed: false };
let installPrompt: InstallPromptEvent | null = null;
let applyUpdate: () => void = () => {};
const listeners = new Set<() => void>();

function set(patch: Partial<PwaState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePwa(): PwaState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
}

/** A new version is ready: `apply` switches to it and reloads the page. */
export function setUpdateReady(apply: () => void) {
  applyUpdate = apply;
  set({ updateReady: true });
}

export function updateNow() {
  applyUpdate();
}

/**
 * Listens, from the start of the app, for the browser's offer to install it (it comes once, early)
 * and for its installation.
 */
export function listenForInstall(target: Window = window) {
  const standalone = target.matchMedia?.('(display-mode: standalone)').matches ?? false;
  set({ installed: standalone });
  target.addEventListener('beforeinstallprompt', (event) => {
    // The app offers it in the settings, rather than the browser's banner on a phone.
    event.preventDefault();
    installPrompt = event as InstallPromptEvent;
    set({ canInstall: true });
  });
  target.addEventListener('appinstalled', () => {
    installPrompt = null;
    set({ canInstall: false, installed: true });
  });
}

/** Opens the browser's install dialog. A prompt serves once, whatever the answer. */
export async function install(): Promise<void> {
  const prompt = installPrompt;
  if (!prompt) return;
  installPrompt = null;
  set({ canInstall: false });
  await prompt.prompt();
  await prompt.userChoice;
}

/** For the tests: back to a fresh start. */
export function resetPwa() {
  state = { updateReady: false, canInstall: false, installed: false };
  installPrompt = null;
  applyUpdate = () => {};
  for (const listener of listeners) listener();
}
