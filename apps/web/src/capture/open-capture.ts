/** Sent by openCapture, heard by CaptureShortcut. */
export const OPEN_CAPTURE_EVENT = 'damdipedia:open-capture';

/** Opens the capture, as N does: the + of the phone's bottom bar. */
export function openCapture() {
  window.dispatchEvent(new Event(OPEN_CAPTURE_EVENT));
}
