import { WifiOff } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { pwaText } from '@/texts/pwa';

function subscribe(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

/**
 * The installed app opens without a network, but its data stays online (offline use comes later,
 * spec 16): it says so instead of loading forever.
 */
export function OfflineNotice() {
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  if (online) return null;

  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-xl border-2 border-border bg-card p-4 text-muted-foreground"
    >
      <WifiOff aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <p>{pwaText.offline}</p>
    </div>
  );
}
