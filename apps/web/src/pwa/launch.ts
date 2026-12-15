/** What Chromium browsers pass to the open app when it is launched again (not in lib.dom yet). */
interface LaunchParams {
  readonly targetURL?: string;
}

interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

/**
 * A shortcut of the installed app (Chercher, Journal, À ranger) brings the open window forward
 * instead of opening a second one (manifest launch_handler: focus-existing), and that window goes
 * to the shortcut's page like after a click in the app: a page being edited is not reloaded.
 * Browsers without launch handling open a new window, as before.
 */
export function listenForLaunch(
  navigate: (path: string) => void,
  target: { launchQueue?: LaunchQueue; location: Location } = window,
) {
  target.launchQueue?.setConsumer(({ targetURL }) => {
    if (!targetURL) return;
    const url = new URL(targetURL);
    if (url.origin !== target.location.origin) return;
    const path = url.pathname + url.search + url.hash;
    const here = target.location.pathname + target.location.search + target.location.hash;
    if (path !== here) navigate(path);
  });
}
