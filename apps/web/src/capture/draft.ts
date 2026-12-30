import { ADDED_FILE_KINDS, type Capture, type NewCaptureFile } from '@damdipedia/shared';
import { useCallback, useRef, useState } from 'react';
import { useAuth } from '@/auth/auth-context';

/**
 * What is being told and not filed yet: the text, the files joined to it (their contents wait on
 * this device, lib/kept-files), and the capture saved for it, if any.
 */
export interface Draft {
  text: string;
  captureId: string | null;
  /** The id of the capture this draft creates: sent twice (an answer lost), a single capture. */
  newId: string | null;
  /** Joined here and not sent yet. */
  files: NewCaptureFile[];
}

export const EMPTY_DRAFT: Draft = { text: '', captureId: null, newId: null, files: [] };

/** The draft of a capture already saved: its text, to change. */
export function draftOf(capture: Capture): Draft {
  return { text: capture.raw_text, captureId: capture.id, newId: null, files: [] };
}

function storageKey(userId: string): string {
  return `damdipedia:capture-draft:${userId}`;
}

/** The files of a draft or of a capture kept offline, as stored in this browser. */
export function readCaptureFiles(value: unknown): NewCaptureFile[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is NewCaptureFile => {
    if (typeof item !== 'object' || item === null) return false;
    const file = item as Record<string, unknown>;
    return (
      typeof file.id === 'string' &&
      typeof file.name === 'string' &&
      typeof file.mime === 'string' &&
      typeof file.size_bytes === 'number' &&
      ADDED_FILE_KINDS.some((kind) => kind === file.kind)
    );
  });
}

function readDraft(key: string): Draft {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (typeof value === 'object' && value !== null && 'text' in value) {
      const { text, captureId, newId, files } = value as Record<string, unknown>;
      return {
        text: typeof text === 'string' ? text : '',
        captureId: typeof captureId === 'string' ? captureId : null,
        newId: typeof newId === 'string' ? newId : null,
        files: readCaptureFiles(files),
      };
    }
  } catch {
    // Storage blocked or damaged: start from an empty draft.
  }
  return EMPTY_DRAFT;
}

function writeDraft(key: string, draft: Draft): void {
  try {
    if (draft.text === '' && draft.captureId === null && draft.files.length === 0) {
      localStorage.removeItem(key);
    } else localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Storage blocked: the draft only lives in this screen.
  }
}

/** The files of the draft of an account: their contents must stay on this device. */
export function draftFileIds(userId: string): string[] {
  return readDraft(storageKey(userId)).files.map((file) => file.id);
}

/**
 * Adds a text after the draft of an account, and files after its files (a share from another app,
 * steps 8 and 12): they show in the capture zone of "Aujourd’hui", ready to be filed.
 */
export function addToCaptureDraft(
  userId: string,
  text: string,
  files: readonly NewCaptureFile[] = [],
): void {
  const key = storageKey(userId);
  const draft = readDraft(key);
  const told =
    text.trim() === '' ? draft.text : draft.text.trim() === '' ? text : `${draft.text}\n\n${text}`;
  writeDraft(key, { ...draft, text: told, files: [...draft.files, ...files] });
}

/**
 * The draft of the capture zone, kept in this browser for the signed-in account: a text typed
 * and not sent yet survives leaving the page, with its files. Once sent, the text lives in its
 * capture. With `persist` off, the draft is the screen's own (a capture opened from "À ranger").
 */
export function useCaptureDraft(persist: boolean, initial: Draft = EMPTY_DRAFT) {
  const auth = useAuth();
  const key = storageKey(auth.status === 'signed-in' ? auth.session.user.id : 'anonymous');
  const [draft, setDraftState] = useState<Draft>(() => (persist ? readDraft(key) : initial));
  // Files are joined after a wait (a photo made lighter): what was typed meanwhile stays.
  const latest = useRef(draft);

  const setDraft = useCallback(
    (next: Draft | ((current: Draft) => Draft)) => {
      const value = typeof next === 'function' ? next(latest.current) : next;
      latest.current = value;
      setDraftState(value);
      if (persist) writeDraft(key, value);
    },
    [key, persist],
  );
  return [draft, setDraft] as const;
}

export type SetDraft = ReturnType<typeof useCaptureDraft>[1];
