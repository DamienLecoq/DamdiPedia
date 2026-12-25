import { useCallback, useState } from 'react';
import { useAuth } from '@/auth/auth-context';

/** What is being told and not filed yet: the text, and the capture saved for it, if any. */
export interface Draft {
  text: string;
  captureId: string | null;
}

export const EMPTY_DRAFT: Draft = { text: '', captureId: null };

function storageKey(userId: string): string {
  return `damdipedia:capture-draft:${userId}`;
}

function readDraft(key: string): Draft {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (typeof value === 'object' && value !== null && 'text' in value) {
      const { text, captureId } = value as Record<string, unknown>;
      return {
        text: typeof text === 'string' ? text : '',
        captureId: typeof captureId === 'string' ? captureId : null,
      };
    }
  } catch {
    // Storage blocked or damaged: start from an empty draft.
  }
  return EMPTY_DRAFT;
}

function writeDraft(key: string, draft: Draft): void {
  try {
    if (draft.text === '' && draft.captureId === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Storage blocked: the draft only lives in this screen.
  }
}

/**
 * Adds a text after the draft of an account (a share from another app, step 8): it shows in the
 * capture zone of "Aujourd’hui", ready to be filed.
 */
export function addToCaptureDraft(userId: string, text: string): void {
  const key = storageKey(userId);
  const draft = readDraft(key);
  writeDraft(key, { ...draft, text: draft.text.trim() === '' ? text : `${draft.text}\n\n${text}` });
}

/**
 * The draft of the capture zone, kept in this browser for the signed-in account: a text typed
 * and not sent yet survives leaving the page. Once sent, the text lives in its capture.
 * With `persist` off, the draft is the screen's own (a capture opened from "À ranger").
 */
export function useCaptureDraft(persist: boolean, initial: Draft = EMPTY_DRAFT) {
  const auth = useAuth();
  const key = storageKey(auth.status === 'signed-in' ? auth.session.user.id : 'anonymous');
  const [draft, setDraftState] = useState<Draft>(() => (persist ? readDraft(key) : initial));

  const setDraft = useCallback(
    (next: Draft) => {
      setDraftState(next);
      if (persist) writeDraft(key, next);
    },
    [key, persist],
  );
  return [draft, setDraft] as const;
}
