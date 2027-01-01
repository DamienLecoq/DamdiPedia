import type { Space } from '@damdipedia/shared';
import { SpaceSetupFlow } from '@/space-setup/SpaceSetupFlow';
import { Dialog, DialogContent } from './ui/dialog';

/** « Nouvel espace »: guided by the AI, or empty (spec 6.2). */
export function NewSpaceDialog({
  open,
  onOpenChange,
  onCreated,
  goalId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the new space instead of opening it: the person stays where they are. */
  onCreated?: (space: Space) => void;
  /** The goal it is made for, kept from the start. */
  goalId?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="sm:max-w-xl"
        // A click beside it would lose the answers: the close button and Échap still close it.
        onInteractOutside={(event) => event.preventDefault()}
      >
        {/* Mounted only while open: the creation starts over every time. */}
        <SpaceSetupFlow onDone={() => onOpenChange(false)} onCreated={onCreated} goalId={goalId} />
      </DialogContent>
    </Dialog>
  );
}
