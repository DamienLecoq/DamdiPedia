import {
  docToText,
  entryTypeSchema,
  textToDoc,
  type Capture,
  type EntryType,
  type FieldDef,
  type Space,
  type SystemKind,
} from '@damdipedia/shared';
import {
  bySessionDate,
  RepoError,
  sessionSummary,
  type EntryDetail,
  type EntrySummary,
  type Repo,
  type SpaceInput,
  type TypeInput,
  type TypeSpace,
} from './repo';

interface StoredEntry extends Omit<EntryDetail, 'space_ids'> {
  space_ids: Set<string>;
}

// The fields the screens rely on, as the database gives them at sign-up (spec 10.2).
const SESSION_FIELDS: FieldDef[] = [
  { key: 'date', label: 'Date', kind: 'date', required: true },
  { key: 'duration_min', label: 'Durée', kind: 'number', unit: 'min', min: 0 },
];

const SYSTEM_TYPES: [SystemKind, string, string, FieldDef[]][] = [
  ['session', 'Séance', 'notebook-pen', SESSION_FIELDS],
  ['skill', 'Compétence', 'sprout', []],
  ['goal', 'Objectif', 'flag', []],
  ['source', 'Source', 'file-text', []],
  ['training', 'Entraînement', 'dumbbell', []],
];

/** Captures waiting in "À ranger". */
const PENDING: readonly Capture['status'][] = ['new', 'proposed'];

/**
 * Same behaviour as the database, without a network: the screen tests run on it. Every timestamp
 * is one second after the previous one, so orderings are deterministic.
 */
export function createMemoryRepo(options: { systemTypes?: boolean } = {}): Repo {
  const spaces = new Map<string, Space>();
  const types = new Map<string, EntryType>();
  const typeSpaces = new Map<string, TypeSpace>();
  const entries = new Map<string, StoredEntry>();
  const captures = new Map<string, Capture>();
  let clock = Date.parse('2026-12-13T10:00:00Z');

  /** One tick, like a request: screens see the same order of events as with the database. */
  function settle(): Promise<void> {
    return Promise.resolve();
  }

  function now(): string {
    clock += 1000;
    return new Date(clock).toISOString();
  }

  function clone<T>(value: T): T {
    return structuredClone(value);
  }

  function found<T>(value: T | undefined): T {
    if (value === undefined) throw new RepoError('not_found');
    return value;
  }

  function requireName(name: string | undefined): void {
    if (name !== undefined && name.trim() === '') throw new RepoError('invalid', 'empty name');
  }

  function propose(typeId: string, spaceId: string): void {
    typeSpaces.set(`${typeId}:${spaceId}`, { type_id: typeId, space_id: spaceId });
  }

  function knownSpaces(spaceIds: string[]): string[] {
    for (const id of spaceIds) if (!spaces.has(id)) throw new RepoError('invalid', 'unknown space');
    return [...new Set(spaceIds)];
  }

  function detail(entry: StoredEntry): EntryDetail {
    return clone({ ...entry, space_ids: [...entry.space_ids] });
  }

  function isSystemEntry(entry: StoredEntry): boolean {
    return (types.get(entry.type_id)?.system_kind ?? null) !== null;
  }

  function sessionType(): EntryType {
    const type = [...types.values()].find((candidate) => candidate.system_kind === 'session');
    if (!type) throw new RepoError('not_found', 'session type');
    return type;
  }

  function pendingCapture(id: string): Capture {
    const capture = found(captures.get(id));
    if (!PENDING.includes(capture.status)) throw new RepoError('not_found');
    return capture;
  }

  /** Read through the same schema as the database rows. */
  function readType(type: EntryType): EntryType {
    return entryTypeSchema.parse(clone(type));
  }

  if (options.systemTypes) {
    for (const [kind, name, icon, fields] of SYSTEM_TYPES) {
      const id = crypto.randomUUID();
      const at = now();
      types.set(id, {
        id,
        name,
        icon,
        color: null,
        system_kind: kind,
        fields: clone(fields),
        display: {},
        created_at: at,
        updated_at: at,
      });
    }
  }

  return {
    async listSpaces() {
      await settle();
      return clone(
        [...spaces.values()].sort(
          (a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at),
        ),
      );
    },

    async createSpace(input: SpaceInput) {
      await settle();
      requireName(input.name);
      const position = Math.max(0, ...[...spaces.values()].map((space) => space.position)) + 1;
      const at = now();
      const space: Space = {
        id: crypto.randomUUID(),
        icon: null,
        ...input,
        position,
        archived_at: null,
        created_at: at,
        updated_at: at,
      };
      spaces.set(space.id, space);
      return clone(space);
    },

    async updateSpace(id, { archived, ...patch }) {
      await settle();
      requireName(patch.name);
      const space = found(spaces.get(id));
      Object.assign(space, patch, { updated_at: now() });
      if (archived !== undefined) space.archived_at = archived ? now() : null;
      return clone(space);
    },

    async deleteSpace(id) {
      await settle();
      found(spaces.get(id));
      for (const entry of entries.values()) {
        if (entry.space_ids.has(id) && entry.space_ids.size === 1) {
          throw new RepoError('space_not_empty');
        }
      }
      spaces.delete(id);
      for (const entry of entries.values()) entry.space_ids.delete(id);
      for (const [key, link] of typeSpaces) if (link.space_id === id) typeSpaces.delete(key);
    },

    async listTypes() {
      await settle();
      return [...types.values()]
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map(readType);
    },

    async createType(input: TypeInput) {
      await settle();
      requireName(input.name);
      const at = now();
      const type: EntryType = {
        id: crypto.randomUUID(),
        color: null,
        ...clone(input),
        system_kind: null,
        display: {},
        created_at: at,
        updated_at: at,
      };
      types.set(type.id, type);
      return readType(type);
    },

    async updateType(id, patch) {
      await settle();
      requireName(patch.name);
      const type = found(types.get(id));
      Object.assign(type, clone(patch), { updated_at: now() });
      return readType(type);
    },

    async deleteType(id) {
      await settle();
      const type = found(types.get(id));
      if (type.system_kind !== null) throw new RepoError('not_found');
      for (const entry of entries.values()) {
        if (entry.type_id === id) throw new RepoError('type_in_use');
      }
      types.delete(id);
      for (const [key, link] of typeSpaces) if (link.type_id === id) typeSpaces.delete(key);
    },

    async listTypeSpaces() {
      await settle();
      return clone([...typeSpaces.values()]);
    },

    async setSpaceTypes(spaceId, typeIds) {
      await settle();
      // Like the foreign keys: proposing needs a known space and known types.
      if (typeIds.length > 0 && !spaces.has(spaceId))
        throw new RepoError('invalid', 'unknown space');
      for (const typeId of typeIds) {
        if (!types.has(typeId)) throw new RepoError('invalid', 'unknown type');
      }
      for (const [key, link] of typeSpaces) {
        if (link.space_id === spaceId && !typeIds.includes(link.type_id)) typeSpaces.delete(key);
      }
      for (const typeId of typeIds) propose(typeId, spaceId);
    },

    async listSpaceEntries(spaceId) {
      await settle();
      const list: EntrySummary[] = [...entries.values()]
        .filter(
          (entry) =>
            entry.deleted_at === null && entry.space_ids.has(spaceId) && !isSystemEntry(entry),
        )
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map(({ id, type_id, title, updated_at }) => ({ id, type_id, title, updated_at }));
      return list;
    },

    async getEntry(id) {
      await settle();
      const entry = entries.get(id);
      return entry ? detail(entry) : null;
    },

    async createEntry({ typeId, spaceIds, title = '' }) {
      await settle();
      if (spaceIds.length === 0) throw new RepoError('needs_a_space');
      if (!types.has(typeId)) throw new RepoError('invalid', 'unknown type');
      const ids = knownSpaces(spaceIds);
      const at = now();
      const entry: StoredEntry = {
        id: crypto.randomUUID(),
        type_id: typeId,
        title,
        fields: {},
        content: null,
        content_text: '',
        deleted_at: null,
        created_at: at,
        updated_at: at,
        space_ids: new Set(ids),
      };
      entries.set(entry.id, entry);
      for (const spaceId of ids) propose(typeId, spaceId);
      return entry.id;
    },

    async updateEntry(id, patch) {
      await settle();
      const entry = found(entries.get(id));
      Object.assign(entry, clone(patch), { updated_at: now() });
    },

    async setEntrySpaces(id, spaceIds) {
      await settle();
      if (spaceIds.length === 0) throw new RepoError('needs_a_space');
      const entry = found(entries.get(id));
      entry.space_ids = new Set(knownSpaces(spaceIds));
    },

    async trashEntry(id) {
      await settle();
      const entry = found(entries.get(id));
      entry.deleted_at = now();
      entry.updated_at = entry.deleted_at;
    },

    async listPendingCaptures() {
      await settle();
      return clone(
        [...captures.values()]
          .filter((capture) => PENDING.includes(capture.status))
          .sort((a, b) => b.created_at.localeCompare(a.created_at)),
      );
    },

    async createCapture(text) {
      await settle();
      if (text.trim() === '') throw new RepoError('invalid', 'empty capture');
      const at = now();
      const capture: Capture = {
        id: crypto.randomUUID(),
        raw_text: text,
        mode: 'manual',
        status: 'new',
        session_entry_id: null,
        created_at: at,
        updated_at: at,
      };
      captures.set(capture.id, capture);
      return clone(capture);
    },

    async updateCaptureText(id, text) {
      await settle();
      if (text.trim() === '') throw new RepoError('invalid', 'empty capture');
      const capture = pendingCapture(id);
      Object.assign(capture, { raw_text: text, updated_at: now() });
      return clone(capture);
    },

    async discardCapture(id) {
      await settle();
      const capture = pendingCapture(id);
      Object.assign(capture, { status: 'discarded', updated_at: now() });
    },

    async fileCaptureAsSession(id, { spaceId, date }) {
      await settle();
      const capture = found(captures.get(id));
      if (!PENDING.includes(capture.status)) throw new RepoError('capture_filed');
      if (!spaces.has(spaceId)) throw new RepoError('invalid', 'unknown space');
      const content = textToDoc(capture.raw_text);
      const at = now();
      const session: StoredEntry = {
        id: crypto.randomUUID(),
        type_id: sessionType().id,
        title: '',
        fields: { date },
        content,
        content_text: docToText(content),
        deleted_at: null,
        created_at: at,
        updated_at: at,
        space_ids: new Set([spaceId]),
      };
      entries.set(session.id, session);
      Object.assign(capture, {
        status: 'done',
        mode: 'manual',
        session_entry_id: session.id,
        updated_at: at,
      });
      return session.id;
    },

    async unfileCapture(id) {
      await settle();
      const capture = found(captures.get(id));
      if (capture.status !== 'done') throw new RepoError('invalid', 'capture not filed');
      if (capture.session_entry_id) entries.delete(capture.session_entry_id);
      Object.assign(capture, { status: 'new', session_entry_id: null, updated_at: now() });
    },

    async listSessions() {
      await settle();
      return [...entries.values()]
        .filter(
          (entry) =>
            types.get(entry.type_id)?.system_kind === 'session' && entry.deleted_at === null,
        )
        .map((entry) => sessionSummary({ ...clone(entry), space_ids: [...entry.space_ids] }))
        .sort(bySessionDate);
    },
  };
}
