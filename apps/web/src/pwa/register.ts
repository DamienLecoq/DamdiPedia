import { registerSW } from 'virtual:pwa-register';
import { listenForInstall, setUpdateReady } from './state';

const HOUR = 60 * 60 * 1000;
const RELOADED = 'damdipedia-reloaded-for-update';

/**
 * Registers the service worker of the installable app (spec 14) and looks for a new version every
 * hour. Production only: in development, the files change all the time.
 */
export function startPwa() {
  listenForInstall();
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

  const update = registerSW({
    onNeedRefresh() {
      setUpdateReady(() => void update(true));
    },
    onRegisteredSW(_url, registration) {
      if (registration) setInterval(() => void registration.update(), HOUR);
    },
  });

  // A page opened before a deployment asks for a script that is no longer on the server: once,
  // the page reloads on the new version instead of breaking.
  window.addEventListener('vite:preloadError', (event) => {
    if (sessionStorage.getItem(RELOADED)) return;
    event.preventDefault();
    sessionStorage.setItem(RELOADED, '1');
    window.location.reload();
  });
  window.addEventListener('load', () => sessionStorage.removeItem(RELOADED));
}
