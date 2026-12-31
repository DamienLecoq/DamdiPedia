import { onlineManager } from '@tanstack/react-query';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
  // Drafts and remembered choices live in the browser: each test starts from a clean one.
  if (typeof localStorage !== 'undefined') localStorage.clear();
  onlineManager.setOnline(true);
});

// What jsdom lacks and the menus (Radix, Floating UI) or the editor (ProseMirror) call. The
// integration tests run without a DOM: nothing to add there.
if (typeof window !== 'undefined') {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver ??= ResizeObserverStub;

  const noRects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
  Range.prototype.getClientRects ??= () => noRects;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  Element.prototype.scrollIntoView ??= () => {};
  document.elementFromPoint ??= () => null;
}
