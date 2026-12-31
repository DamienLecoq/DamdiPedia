import type { EntryBase, EntryPatch, KeptEditResult } from '@/data/repo';
import { repoErrorCode } from '@/data/repo';
import {
  onSentElsewhere,
  readList,
  sendList,
  useSendingFailed,
  useStoredList,
  writeList,
} from '@/lib/stored-list';
import {
  editFields,
  fieldsLeft,
  keysOf,
  sameValue,
  withFieldEdit,
  type FieldEdit,
  type Fields,
} from './kept-fields';

/**
 * The changes made to an entry and not sent yet (step 13), kept in this browser with the entry as
 * this device last read it (`base`), so that what changed elsewhere meanwhile is kept too. What
 * is typed on its page is kept without a network only; what changes in one gesture (a level, a
 * card moved to another column) is always kept first, then sent.
 */
export interface KeptEdit {
  entryId: string;
  /** Its title as changed here: the line that says what waits names it. */
  title: string;
  base: EntryBase;
  /**
   * The changes, newer over older: the title, the text, the fields. Its fields and those of the
   * base go together (`FieldEdit`): all of them, or only some.
   */
  patch: EntryPatch;
  /** When the last of them was made. */
  at?: string;
  /** Grows with each change kept: a sending knows whether more came meanwhile. */
  rev: number;
}

/** Said once the changes are sent: a conflict (kept in the history), or an entry gone for good. */
export interface EditNotice {
  entryId: string;
  title: string;
  kind: 'conflict' | 'gone';
}

function editsKey(userId: string): string {
  return `damdipedia:kept-edits:${userId}`;
}

function noticesKey(userId: string): string {
  return `damdipedia:edit-notices:${userId}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isKeptEdit(value: unknown): value is KeptEdit {
  if (!isObject(value)) return false;
  const { base, patch } = value;
  return (
    typeof value.entryId === 'string' &&
    typeof value.title === 'string' &&
    typeof value.rev === 'number' &&
    isObject(base) &&
    typeof base.title === 'string' &&
    isObject(base.fields) &&
    isObject(patch)
  );
}

function isNotice(value: unknown): value is EditNotice {
  return (
    isObject(value) &&
    typeof value.entryId === 'string' &&
    typeof value.title === 'string' &&
    (value.kind === 'conflict' || value.kind === 'gone')
  );
}

export function readKeptEdits(userId: string): KeptEdit[] {
  return readList(editsKey(userId), isKeptEdit);
}

export function readKeptEdit(userId: string, entryId: string): KeptEdit | null {
  return readKeptEdits(userId).find((edit) => edit.entryId === entryId) ?? null;
}

/** The fields an edit changes; null when it changes none. */
function fieldEditOf({ base, patch }: Pick<KeptEdit, 'base' | 'patch'>): FieldEdit | null {
  return patch.fields === undefined ? null : { base: base.fields, patch: patch.fields };
}

/** The fields of an entry as this device shows them: with those an edit changes over them. */
export function withKeptFields(fields: Fields, kept: Pick<KeptEdit, 'base' | 'patch'>): Fields {
  const changed = fieldEditOf(kept);
  return changed ? withFieldEdit(fields, changed) : fields;
}

/** An entry as it opens: with the changes kept here and not sent yet. */
export function openedWithKeptEdit(userId: string, entry: EntryBase & { id: string }): EntryBase {
  const kept = readKeptEdit(userId, entry.id);
  if (!kept) return entry;
  return {
    title: kept.patch.title ?? entry.title,
    fields: withKeptFields(entry.fields, kept),
    content: 'content' in kept.patch ? kept.patch.content : entry.content,
  };
}

function keep(
  userId: string,
  existing: KeptEdit | null,
  next: Omit<KeptEdit, 'at' | 'rev'>,
  options?: { orInTab: boolean },
): void {
  const others = readKeptEdits(userId).filter((edit) => edit.entryId !== next.entryId);
  const edit: KeptEdit = {
    ...next,
    at: new Date().toISOString(),
    rev: (existing?.rev ?? 0) + 1,
  };
  writeList(editsKey(userId), [...others, edit], options);
}

/**
 * Keeps changes to an entry until the network is back, after those already kept for it. `read` is
 * the entry as last read: what was not changed here yet starts from there. `patch.fields` holds all
 * its fields. Throws when this browser cannot store them.
 */
export function keepEdit(
  userId: string,
  entryId: string,
  read: EntryBase,
  patch: EntryPatch,
): void {
  const existing = readKeptEdit(userId, entryId);
  const kept = existing && fieldEditOf(existing);
  const fields =
    patch.fields &&
    editFields(
      kept,
      read.fields,
      patch.fields,
      keysOf(kept?.base, kept?.patch, read.fields, patch.fields),
    );
  keep(userId, existing, {
    entryId,
    title: patch.title ?? existing?.title ?? read.title,
    base: {
      title: existing?.patch.title === undefined ? read.title : existing.base.title,
      fields: fields?.base ?? existing?.base.fields ?? read.fields,
      content: existing && 'content' in existing.patch ? existing.base.content : read.content,
    },
    patch: { ...existing?.patch, ...patch, ...(fields && { fields: fields.patch }) },
  });
}

/**
 * Keeps the fields of an entry changed in one gesture, after what is kept already for it: `entry`
 * as the screen shows it, `fields` as they become. Only those that change are kept and sent: the
 * others may have changed elsewhere since the screen read them. In this tab alone when this browser
 * stores nothing.
 */
export function keepFields(
  userId: string,
  entry: { id: string; title: string; fields: Fields },
  fields: Fields,
): void {
  const changed = [...keysOf(entry.fields, fields)].filter(
    (key) => !sameValue(entry.fields[key], fields[key]),
  );
  if (changed.length === 0) return;
  const existing = readKeptEdit(userId, entry.id);
  const edit = editFields(existing && fieldEditOf(existing), entry.fields, fields, changed);
  keep(
    userId,
    existing,
    {
      entryId: entry.id,
      title: existing?.title ?? entry.title,
      base: { ...(existing?.base ?? { title: entry.title, content: null }), fields: edit.base },
      patch: { ...existing?.patch, fields: edit.patch },
    },
    { orInTab: true },
  );
}

/** What is left to send of an edit once `sent` went through, the entry now holding `stored`. */
function editLeft(current: KeptEdit, sent: KeptEdit, stored: Fields): KeptEdit | null {
  const { patch } = current;
  const changed = fieldEditOf(current);
  const fields = changed && fieldsLeft(changed, fieldEditOf(sent), stored);
  const titled = patch.title !== undefined && patch.title !== sent.patch.title;
  const written =
    'content' in patch &&
    !('content' in sent.patch && sameValue(patch.content, sent.patch.content));
  if (!fields && !titled && !written) return null;
  return {
    ...current,
    base: {
      title: sent.patch.title ?? current.base.title,
      fields: fields?.base ?? {},
      content: 'content' in sent.patch ? sent.patch.content : current.base.content,
    },
    patch: {
      ...(titled && { title: patch.title }),
      ...(written && { content: patch.content, content_text: patch.content_text }),
      ...(fields && { fields: fields.patch }),
    },
  };
}

/** An edit is sent: forgotten, but for what changed meanwhile, which is sent next. */
function forget(userId: string, sent: KeptEdit, stored: Fields): void {
  const edits = readKeptEdits(userId).flatMap((edit) => {
    if (edit.entryId !== sent.entryId) return [edit];
    return edit.rev === sent.rev ? [] : (editLeft(edit, sent, stored) ?? []);
  });
  writeList(editsKey(userId), edits, { orInTab: true });
}

export function readEditNotices(userId: string): EditNotice[] {
  return readList(noticesKey(userId), isNotice);
}

function addNotice(userId: string, notice: EditNotice): void {
  const notices = readEditNotices(userId).filter((item) => item.entryId !== notice.entryId);
  try {
    writeList(noticesKey(userId), [...notices, notice]);
  } catch {
    // Not said: the history still keeps the other state.
  }
}

export function dismissEditNotice(userId: string, entryId: string): void {
  try {
    writeList(
      noticesKey(userId),
      readEditNotices(userId).filter((notice) => notice.entryId !== entryId),
    );
  } catch {
    // Said again next time.
  }
}

/** The entries changed in this browser without a network, waiting to be sent. */
export function useKeptEdits(userId: string): KeptEdit[] {
  return useStoredList(editsKey(userId), isKeptEdit);
}

/** Their last sending failed: they wait for the next one. */
export function useEditsFailed(userId: string): boolean {
  return useSendingFailed(editsKey(userId));
}

/** Another tab of the app sent some of them. */
export function onEditsSentElsewhere(
  userId: string,
  listener: (edits: KeptEdit[]) => void,
): () => void {
  return onSentElsewhere(editsKey(userId), isKeptEdit, (edit) => edit.entryId, listener);
}

/** What the sending of kept changes has to say. */
export function useEditNotices(userId: string): EditNotice[] {
  return useStoredList(noticesKey(userId), isNotice);
}

export interface EditSender {
  apply: (edit: KeptEdit) => Promise<KeptEditResult>;
  /**
   * Once applied, as it is forgotten here: what the screens read follows at that same moment, so
   * that they never go back to what was before.
   */
  applied: (edit: KeptEdit, result: KeptEditResult) => void;
  /** The entry was deleted for good elsewhere. */
  gone: (edit: KeptEdit) => void;
}

/**
 * Sends the kept changes, entry by entry. An entry that is gone for good is said so and its
 * changes are dropped. `failed` is true when some could not be sent: without a network, nothing
 * more is tried; one refused for another reason does not hold the others.
 */
export function sendKeptEdits(
  userId: string,
  sender: EditSender,
): Promise<{ sent: number; failed: boolean }> {
  return sendList(editsKey(userId), async () => {
    let sent = 0;
    let failed = false;
    for (const edit of readKeptEdits(userId)) {
      const { entryId, title } = edit;
      let result: KeptEditResult;
      try {
        result = await sender.apply(edit);
      } catch (error) {
        const code = repoErrorCode(error);
        if (code === 'not_found') {
          addNotice(userId, { entryId, title, kind: 'gone' });
          dropGone(userId, entryId);
          sender.gone(edit);
          continue;
        }
        failed = true;
        if (code === 'network') break;
        continue;
      }
      sender.applied(edit, result);
      forget(userId, edit, result.fields);
      if (result.conflict) addNotice(userId, { entryId, title, kind: 'conflict' });
      sent += 1;
    }
    return { sent, failed };
  });
}

function dropGone(userId: string, entryId: string): void {
  const edits = readKeptEdits(userId).filter((edit) => edit.entryId !== entryId);
  writeList(editsKey(userId), edits, { orInTab: true });
}
