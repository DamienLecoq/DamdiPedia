import { CloudUpload } from 'lucide-react';
import { useUserId } from '@/auth/auth-context';
import { keptEditsText } from '@/texts/entries';
import { useKeptChanges, type KeptChange } from './kept-changes';
import { useKeptEdits, type KeptEdit } from './kept-edits';
import { useHeld } from './useHeld';

const none = () => false;

/**
 * Says, beside what was just checked or moved, that it is kept on this device until the network
 * is back (step 13): `edit` and `change` tell what is shown there. Nothing while it is on its way.
 */
export function KeptHere({
  edit = none,
  change = none,
}: {
  edit?: (edit: KeptEdit) => boolean;
  change?: (change: KeptChange) => boolean;
}) {
  const userId = useUserId();
  const held = useHeld(userId);
  const edits = useKeptEdits(userId);
  const changes = useKeptChanges(userId);
  if (!held || !(edits.some(edit) || changes.some(change))) return null;
  return (
    <p role="status" className="flex items-center gap-2 text-sm font-bold text-muted-foreground">
      <CloudUpload aria-hidden="true" className="size-4 shrink-0" />
      {keptEditsText.saved}
    </p>
  );
}
