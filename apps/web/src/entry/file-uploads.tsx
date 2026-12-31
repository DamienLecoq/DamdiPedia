import {
  ACCEPTED_FILE_EXTENSIONS,
  ACCEPTED_RECORDING_EXTENSIONS,
  recordingKind,
} from '@damdipedia/shared';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAddFile, useExtractFile } from '@/data/queries';
import { HEIC_EXTENSIONS } from '@/lib/heic';
import { describeError } from '@/texts/errors';
import { filesText } from '@/texts/files';

export interface FileUploads {
  /** Adds the files to the entry, one after the other, then reads their text. */
  upload: (files: File[]) => Promise<void>;
  /** Opens the file picker. */
  pick: () => void;
  /** Names of the files being sent, or waiting their turn. */
  sending: string[];
  problems: string[];
  /** The hidden file input that `pick` opens. */
  picker: ReactNode;
}

/**
 * Adding files to an entry: from the picker, the menu or a drop on the page. Recorded courses
 * are not kept but transcribed: they go to `onRecordings`.
 */
export function useFileUploads(
  entryId: string,
  onRecordings?: (files: File[]) => void,
): FileUploads {
  const add = useAddFile();
  const extract = useExtractFile();
  const input = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState<{ key: string; name: string }[]>([]);
  const [problems, setProblems] = useState<string[]>([]);

  async function upload(all: File[]) {
    const recordings = onRecordings ? all.filter((file) => recordingKind(file.name)) : [];
    if (recordings.length > 0) onRecordings?.(recordings);
    const files = all.filter((file) => !recordings.includes(file));
    if (files.length === 0) return;
    setProblems([]);
    const queued = files.map((file) => ({ key: crypto.randomUUID(), file }));
    setSending((current) => [
      ...current,
      ...queued.map(({ key, file }) => ({ key, name: file.name })),
    ]);
    for (const { key, file } of queued) {
      try {
        const added = await add.mutateAsync({ entryId, file });
        if (added.extract_status === 'pending') extract.mutate({ file: added, blob: file });
      } catch (error) {
        setProblems((current) => [
          ...current,
          `${filesText.addFailed(file.name)} ${describeError(error)}`,
        ]);
      } finally {
        setSending((current) => current.filter((item) => item.key !== key));
      }
    }
  }

  return {
    upload,
    pick: () => input.current?.click(),
    sending: sending.map((item) => item.name),
    problems,
    picker: (
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={[
          ...ACCEPTED_FILE_EXTENSIONS,
          ...HEIC_EXTENSIONS,
          ...(onRecordings ? ACCEPTED_RECORDING_EXTENSIONS : []),
        ].join(',')}
        aria-label={filesText.add}
        onChange={(event) => {
          const chosen = [...(event.target.files ?? [])];
          // The same file can be chosen again later.
          event.target.value = '';
          if (chosen.length > 0) void upload(chosen);
        }}
      />
    ),
  };
}

/** Files dropped anywhere on the page are added to the entry; a frame says so while dragging. */
export function useFileDrop(onFiles: (files: File[]) => void): boolean {
  const [dragging, setDragging] = useState(false);
  const callback = useRef(onFiles);
  useEffect(() => {
    callback.current = onFiles;
  });

  useEffect(() => {
    let depth = 0;
    const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
    const enter = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      depth += 1;
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const over = (event: DragEvent) => {
      if (carriesFiles(event)) event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      // The browser would open the file in place of the app.
      event.preventDefault();
      depth = 0;
      setDragging(false);
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length > 0) callback.current(files);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);

  return dragging;
}
