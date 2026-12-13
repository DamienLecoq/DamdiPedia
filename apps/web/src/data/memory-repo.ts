import {
  docToText,
  entryTypeSchema,
  textToDoc,
  type AiProposal,
  type Capture,
  type EntryType,
  type FieldDef,
  type ProposalEdit,
  type ProposalInput,
  type SessionInput,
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

/** What the `api` Worker gives `file_capture_with_ai` once the AI has answered. */
export interface AiFilingInput {
  captureId: string;
  rawText: string;
  session: SessionInput;
  proposals: ProposalInput[];
}

/** The in-memory repo, plus the filing the Worker does in the app: the tests play its part. */
export interface MemoryRepo extends Repo {
  fileCaptureWithAi(input: AiFilingInput): Promise<string>;
}

interface StoredRelation {
  id: string;
  from_id: string;
  to_id: string;
  kind: string;
}

interface StoredVersion {
  id: string;
  entry_id: string;
  snapshot: Pick<StoredEntry, 'title' | 'fields' | 'content' | 'content_text' | 'raw_text'>;
  reason: string;
}

/** Order of application: new entries first, then changes, then links (which may need both). */
const OP_ORDER: Record<string, number> = { create_entry: 0, update_entry: 1, link: 2 };
/** Order of undoing: the other way round. */
const UNDO_ORDER: Record<string, number> = { link: 0, update_entry: 1, create_entry: 2 };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Like jsonb_strip_nulls on the first level: a null value empties the field. */
function withoutNulls(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null));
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
export function createMemoryRepo(options: { systemTypes?: boolean } = {}): MemoryRepo {
  const spaces = new Map<string, Space>();
  const types = new Map<string, EntryType>();
  let typeSpaces = new Map<string, TypeSpace>();
  let entries = new Map<string, StoredEntry>();
  let captures = new Map<string, Capture>();
  let proposals = new Map<string, AiProposal>();
  let versions = new Map<string, StoredVersion>();
  let relations = new Map<string, StoredRelation>();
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

  function addSpace(input: SpaceInput): Space {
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
    return space;
  }

  function addType(input: TypeInput): EntryType {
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
    return type;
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

  /** A capture not filed yet: the only one whose text changes, or that can be discarded. */
  function newCapture(id: string): Capture {
    const capture = found(captures.get(id));
    if (capture.status !== 'new') throw new RepoError('not_found');
    return capture;
  }

  /** All or nothing, like a database function: on an error, nothing has changed. */
  function transaction<T>(work: () => T): T {
    const saved = structuredClone({
      typeSpaces,
      entries,
      captures,
      proposals,
      versions,
      relations,
    });
    try {
      return work();
    } catch (error) {
      ({ typeSpaces, entries, captures, proposals, versions, relations } = saved);
      throw error;
    }
  }

  /** Deleting an entry removes its links, as the foreign keys do. */
  function deleteEntry(id: string): void {
    entries.delete(id);
    for (const [key, relation] of relations) {
      if (relation.from_id === id || relation.to_id === id) relations.delete(key);
    }
  }

  function snapshot(entry: StoredEntry): StoredVersion['snapshot'] {
    return clone({
      title: entry.title,
      fields: entry.fields,
      content: entry.content,
      content_text: entry.content_text,
      raw_text: entry.raw_text,
    });
  }

  function keepVersion(entry: StoredEntry, reason: string): string {
    const id = crypto.randomUUID();
    versions.set(id, { id, entry_id: entry.id, snapshot: snapshot(entry), reason });
    return id;
  }

  function resolveRef(ref: unknown, capture: Capture): string | null {
    if (!isObject(ref)) return null;
    if ('session' in ref) return capture.session_entry_id;
    if (typeof ref.entry_id === 'string') {
      const entry = entries.get(ref.entry_id);
      return entry && entry.deleted_at === null ? entry.id : null;
    }
    if (typeof ref.proposal_id === 'string') {
      const proposal = proposals.get(ref.proposal_id);
      const entryId = proposal?.status === 'applied' ? proposal.result?.entry_id : undefined;
      return typeof entryId === 'string' ? entryId : null;
    }
    return null;
  }

  function applyProposal(proposal: AiProposal, capture: Capture, edit: ProposalEdit = {}): void {
    const payload = clone(proposal.payload);
    if (edit.title !== undefined) payload.title = edit.title;
    if (edit.fields) {
      payload.fields = { ...(isObject(payload.fields) ? payload.fields : {}), ...edit.fields };
    }
    const fields = isObject(payload.fields) ? payload.fields : {};
    const decided = { status: 'applied' as const, payload };

    switch (proposal.op) {
      case 'create_entry': {
        const spaceIds = Array.isArray(payload.space_ids) ? payload.space_ids.map(String) : [];
        if (spaceIds.length === 0) throw new RepoError('needs_a_space');
        const typeId = String(payload.type_id);
        if (!types.has(typeId)) throw new RepoError('invalid', 'unknown type');
        const ids = knownSpaces(spaceIds);
        const at = now();
        const content = isObject(payload.content) ? payload.content : null;
        const entry: StoredEntry = {
          id: crypto.randomUUID(),
          type_id: typeId,
          title: typeof payload.title === 'string' ? payload.title.trim() : '',
          fields: withoutNulls(fields),
          content,
          content_text:
            content && typeof payload.content_text === 'string' ? payload.content_text : '',
          raw_text: null,
          deleted_at: null,
          created_at: at,
          updated_at: at,
          space_ids: new Set(ids),
        };
        entries.set(entry.id, entry);
        for (const spaceId of ids) propose(typeId, spaceId);
        Object.assign(proposal, decided, { result: { entry_id: entry.id } });
        return;
      }
      case 'update_entry': {
        const entry = entries.get(proposal.target_entry_id ?? '');
        if (!entry || entry.deleted_at !== null) throw new RepoError('not_found');
        const versionId = keepVersion(entry, 'librarian');
        Object.assign(entry, {
          fields: withoutNulls({ ...entry.fields, ...clone(fields) }),
          updated_at: now(),
        });
        Object.assign(proposal, decided, { result: { version_id: versionId } });
        return;
      }
      case 'link': {
        const from = resolveRef(payload.from, capture);
        const to = resolveRef(payload.to, capture);
        if (!from || !to || from === to) {
          proposal.status = 'rejected';
          return;
        }
        const kind = typeof payload.kind === 'string' ? payload.kind : 'mentions';
        const exists = [...relations.values()].some(
          (relation) =>
            relation.from_id === from && relation.to_id === to && relation.kind === kind,
        );
        let relationId: string | null = null;
        if (!exists) {
          relationId = crypto.randomUUID();
          relations.set(relationId, { id: relationId, from_id: from, to_id: to, kind });
        }
        Object.assign(proposal, { status: 'applied', result: { relation_id: relationId } });
        return;
      }
    }
  }

  function revertProposal(proposal: AiProposal): void {
    if (proposal.status !== 'applied') return;
    const result = proposal.result ?? {};
    switch (proposal.op) {
      case 'create_entry':
        if (typeof result.entry_id === 'string') deleteEntry(result.entry_id);
        break;
      case 'update_entry': {
        const version = versions.get(String(result.version_id));
        const entry = entries.get(proposal.target_entry_id ?? '');
        if (version && entry) {
          // The state being undone is kept too: nothing is lost.
          keepVersion(entry, 'undo');
          Object.assign(entry, clone(version.snapshot), { updated_at: now() });
        }
        break;
      }
      case 'link':
        if (typeof result.relation_id === 'string') relations.delete(result.relation_id);
        break;
    }
    Object.assign(proposal, { status: 'pending', result: null });
  }

  function proposalsOf(captureId: string): AiProposal[] {
    return [...proposals.values()]
      .filter((proposal) => proposal.capture_id === captureId)
      .sort((a, b) => a.position - b.position);
  }

  /** Undoes what was applied, latest first. */
  function revertApplied(captureId: string): void {
    proposalsOf(captureId)
      .filter((proposal) => proposal.status === 'applied')
      .sort((a, b) => (UNDO_ORDER[a.op] ?? 9) - (UNDO_ORDER[b.op] ?? 9) || b.position - a.position)
      .forEach(revertProposal);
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
      return clone(addSpace(input));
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

    async createSpaceWithTypes({ space: input, types: newTypes, typeIds }) {
      await settle();
      // All or nothing, like the database function: every name is checked before anything is made.
      requireName(input.name);
      for (const type of newTypes) requireName(type.name);
      const space = addSpace({
        name: input.name.trim(),
        color: input.color,
        description: input.description?.trim() || null,
      });
      for (const type of newTypes) {
        propose(addType({ ...type, name: type.name.trim(), icon: type.icon || null }).id, space.id);
      }
      for (const typeId of typeIds) {
        if (types.get(typeId)?.system_kind === null) propose(typeId, space.id);
      }
      return clone(space);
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
      return readType(addType(input));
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
        raw_text: null,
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
      const capture = newCapture(id);
      Object.assign(capture, { raw_text: text, updated_at: now() });
      return clone(capture);
    },

    async discardCapture(id) {
      await settle();
      const capture = newCapture(id);
      Object.assign(capture, { status: 'discarded', updated_at: now() });
    },

    async fileCaptureAsSession(id, { spaceId, date }) {
      await settle();
      const capture = found(captures.get(id));
      if (capture.status !== 'new') throw new RepoError('capture_filed');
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
        raw_text: null,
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
      transaction(() => {
        const capture = found(captures.get(id));
        if (capture.status !== 'proposed' && capture.status !== 'done') {
          throw new RepoError('invalid', 'capture not filed');
        }
        revertApplied(id);
        for (const proposal of proposalsOf(id)) proposals.delete(proposal.id);
        if (capture.session_entry_id) deleteEntry(capture.session_entry_id);
        Object.assign(capture, {
          status: 'new',
          mode: 'manual',
          session_entry_id: null,
          updated_at: now(),
        });
      });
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

    async listProposals(captureId) {
      await settle();
      return clone(proposalsOf(captureId));
    },

    async decideProposals(captureId, accepted, edits) {
      await settle();
      transaction(() => {
        const capture = found(captures.get(captureId));
        if (capture.status !== 'proposed') throw new RepoError('capture_filed');
        const pending = proposalsOf(captureId)
          .filter((proposal) => proposal.status === 'pending')
          .sort((a, b) => (OP_ORDER[a.op] ?? 9) - (OP_ORDER[b.op] ?? 9) || a.position - b.position);
        for (const proposal of pending) {
          if (accepted.includes(proposal.id)) applyProposal(proposal, capture, edits[proposal.id]);
          else proposal.status = 'rejected';
        }
        Object.assign(capture, { status: 'done', updated_at: now() });
      });
    },

    async undoDecisions(captureId) {
      await settle();
      transaction(() => {
        const capture = found(captures.get(captureId));
        if (
          capture.status !== 'done' ||
          capture.mode !== 'ai' ||
          proposalsOf(captureId).length === 0
        ) {
          throw new RepoError('invalid', 'nothing to undo');
        }
        revertApplied(captureId);
        for (const proposal of proposalsOf(captureId)) {
          Object.assign(proposal, { status: 'pending', result: null });
        }
        Object.assign(capture, { status: 'proposed', updated_at: now() });
      });
    },

    async fileCaptureWithAi({ captureId, rawText, session, proposals: filed }) {
      await settle();
      return transaction(() => {
        const capture = found(captures.get(captureId));
        if (capture.status !== 'new') throw new RepoError('capture_filed');
        if (capture.raw_text !== rawText) throw new RepoError('invalid', 'capture changed');
        if (!spaces.has(session.space_id)) throw new RepoError('invalid', 'unknown space');
        const at = now();
        const fields: Record<string, unknown> = { date: session.date };
        if (session.duration_min !== null) fields.duration_min = session.duration_min;
        const entry: StoredEntry = {
          id: crypto.randomUUID(),
          type_id: sessionType().id,
          title: '',
          fields,
          content: clone(session.content),
          content_text: session.content_text,
          raw_text: capture.raw_text,
          deleted_at: null,
          created_at: at,
          updated_at: at,
          space_ids: new Set([session.space_id]),
        };
        entries.set(entry.id, entry);
        filed.forEach((proposal, index) => {
          proposals.set(proposal.id, {
            id: proposal.id,
            capture_id: captureId,
            op: proposal.op,
            target_entry_id: proposal.target_entry_id,
            payload: clone(proposal.payload),
            preview: clone(proposal.preview),
            reason: proposal.reason,
            quote: proposal.quote,
            position: index + 1,
            status: 'pending',
            result: null,
          });
        });
        Object.assign(capture, {
          status: filed.length > 0 ? 'proposed' : 'done',
          mode: 'ai',
          session_entry_id: entry.id,
          updated_at: at,
        });
        return entry.id;
      });
    },
  };
}
