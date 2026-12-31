import { useOnline } from '@/pwa/online';
import { useChangesFailed } from './kept-changes';
import { useEditsFailed } from './kept-edits';

/**
 * Whether what is kept on this device waits (no network, or one that does not answer), instead of
 * being on its way: only then do the screens say it is kept (step 13).
 */
export function useHeld(userId: string): boolean {
  const online = useOnline();
  const edits = useEditsFailed(userId);
  const changes = useChangesFailed(userId);
  return !online || edits || changes;
}
