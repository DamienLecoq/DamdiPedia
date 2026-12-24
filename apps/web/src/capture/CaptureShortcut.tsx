import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { CaptureFlow } from './CaptureFlow';
import { OPEN_CAPTURE_EVENT } from './open-capture';

/** Id of the capture zone of "Aujourd’hui": the shortcut focuses it instead of opening a dialog. */
export const TODAY_CAPTURE_ID = 'capture';

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/**
 * N, from any screen and outside a text field, opens the capture (spec 6.1, P7), and so does
 * openCapture. On "Aujourd’hui" the capture zone is focused instead.
 */
export function CaptureShortcut() {
  const location = useLocation();
  // The page the dialog was opened on: following a link from it closes it.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  if (openedOn !== null && openedOn !== location.key) setOpenedOn(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'n' && event.key !== 'N') return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || event.isComposing)
        return;
      if (isEditable(event.target)) return;
      // Something is already open over the page.
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      event.preventDefault();
      open();
    }
    function open() {
      const zone = document.getElementById(`${TODAY_CAPTURE_ID}-text`);
      if (zone) zone.focus();
      else setOpenedOn(location.key);
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener(OPEN_CAPTURE_EVENT, open);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener(OPEN_CAPTURE_EVENT, open);
    };
  }, [location.key]);

  return (
    <Dialog
      open={openedOn !== null}
      onOpenChange={(open) => setOpenedOn(open ? location.key : null)}
    >
      <DialogContent aria-describedby={undefined}>
        <CaptureFlow
          idPrefix="capture-dialog"
          autoFocus
          heading={(title) => <DialogTitle className="pr-8">{title}</DialogTitle>}
        />
      </DialogContent>
    </Dialog>
  );
}
