import { useCallback, useEffect, type MouseEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';

/**
 * The way back. The browser's history only says how many screens are behind: which ones is kept
 * here, by their place in it, so that closing something opened from a screen goes back to that
 * screen. Adding it once more would make « Retour » open again what was just closed.
 */
const trail: string[] = [];

/** The place of this screen in the browser's history, 0 for the first, as React Router counts. */
function place(): number | null {
  const state: unknown = window.history.state;
  return typeof state === 'object' &&
    state !== null &&
    'idx' in state &&
    typeof state.idx === 'number'
    ? state.idx
    : null;
}

/** Whether a screen of the app is behind this one. */
export function hasScreenBehind(): boolean {
  return (place() ?? 0) > 0;
}

/** Keeps each screen shown. Used once, above all of them. */
export function useTrail(): void {
  const location = useLocation();
  useEffect(() => {
    const at = place();
    // One opened after going back takes the place of the one gone back from, as in the history.
    if (at !== null) trail[at] = location.pathname + location.search;
  }, [location]);
}

/**
 * A screen is its page, and the skill open on it. What else its address holds (a view, a month) is
 * only how it was left.
 */
function screenOf(path: string): { page: string; skill: string | null } {
  const { pathname, searchParams } = new URL(path, window.location.origin);
  return { page: pathname, skill: searchParams.get('competence') };
}

/**
 * Leaves this screen for `to`: back to it when this one was opened from it, or from a skill of the
 * same space gone through since; otherwise `to` takes the place of this one.
 */
export function useLeave(): (to: string) => void {
  const navigate = useNavigate();
  return useCallback(
    (to: string) => {
      const wanted = screenOf(to);
      const at = place() ?? 0;
      for (let behind = at - 1; behind >= 0; behind -= 1) {
        const path = trail[behind];
        const screen = path === undefined ? null : screenOf(path);
        if (screen?.page !== wanted.page) break;
        if (screen.skill === wanted.skill) {
          void navigate(behind - at);
          return;
        }
      }
      void navigate(to, { replace: true });
    },
    [navigate],
  );
}

/** A link that leaves a screen: a plain click does; with Ctrl or the wheel, it opens a tab. */
export function leaveOnClick(event: MouseEvent, leave: () => void): void {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return;
  event.preventDefault();
  leave();
}
