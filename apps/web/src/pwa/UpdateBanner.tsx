import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { pwaText } from '@/texts/pwa';
import { updateNow, usePwa } from './state';

/**
 * A new version is deployed: the person chooses when to switch, so that nothing being typed is
 * lost to a reload.
 */
export function UpdateBanner() {
  const { updateReady } = usePwa();
  if (!updateReady) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md flex-wrap items-center gap-3 rounded-2xl border-2 border-border bg-card p-4 shadow-lg md:right-6 md:bottom-4 md:left-auto"
    >
      <p className="min-w-0 flex-1">{pwaText.updateReady}</p>
      <Button size="sm" onClick={updateNow}>
        <RefreshCw aria-hidden="true" />
        {pwaText.update}
      </Button>
    </div>
  );
}
