import { WifiOff } from 'lucide-react';
import { pwaText } from '@/texts/pwa';
import { useOnline } from './online';

/**
 * The installed app opens without a network, but its data stays online: it says so instead of
 * loading forever. Only a capture can be told offline (step 9): it is kept until the network is back.
 */
export function OfflineNotice() {
  const online = useOnline();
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
