import {
  entryAiResponseSchema,
  parseFieldDefs,
  profileFromSkills,
  readSkillLevel,
  type EntryAiResponse,
  type ApiConfig,
  type Database,
  type FieldDef,
  type Json,
  type ProposalInput,
  type SessionInput,
} from '@damdipedia/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * What the Librarian reads and writes, as the signed-in user: every query goes through PostgREST
 * with the user's token, so RLS keeps each account to its own data, exactly as in the app.
 */

export interface StoredCapture {
  id: string;
  raw_text: string;
  status: string;
}

export interface ContextSpace {
  id: string;
  name: string;
  description: string | null;
}

export interface ContextType {
  id: string;
  name: string;
  fields: FieldDef[];
  space_ids: string[];
}

export interface EntryRow {
  id: string;
  type_id: string;
  title: string;
  fields: Record<string, unknown>;
  updated_at: string;
}

export interface ContextEntry extends EntryRow {
  space_ids: string[];
}

/** A skill as the Librarian reads it: its things to know not checked yet, in their order. */
/** A thing to know of a skill, checked or not (spec 6.4). */
export interface StoredSkillItem {
  id: string;
  label: string;
  done: boolean;
}

export interface ContextSkill {
  id: string;
  title: string;
  space_ids: string[];
  items: Array<{ id: string; label: string }>;
}

export interface AiUsageRecord {
  feature: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  ok: boolean;
}

export interface FileWithAiInput {
  captureId: string;
  rawText: string;
  session: SessionInput;
  proposals: ProposalInput[];
}

export interface FiledCapture {
  sessionId: string;
  /** Proposals waiting for the review; the others were applied at once (spec 8.4). */
  pending: number;
}

/** An entry as Étoffer and the rewrite read it, with its type. */
export interface StoredEntry {
  id: string;
  type_id: string;
  title: string;
  fields: Record<string, unknown>;
  content: unknown;
  content_text: string;
  deleted_at: string | null;
  type_name: string;
  system_kind: string | null;
  type_fields: FieldDef[];
  space_ids: string[];
}

/** The other end of one of an entry's links. */
export interface StoredLink {
  entry_id: string;
  kind: string;
  outgoing: boolean;
  title: string;
  type_id: string;
  fields: Record<string, unknown>;
  excerpt: string;
}

export type EntryProposalsKind = 'enrich' | 'rewrite';

export interface LibrarianStore {
  getCapture(id: string): Promise<StoredCapture | null>;
  /** Spaces in use, archived ones left out. */
  listSpaces(): Promise<ContextSpace[]>;
  /** The user's own types (not the system ones), with the spaces they are used in. */
  listTypes(): Promise<ContextType[]>;
  searchEntries(query: string, options: { limit: number; any: boolean }): Promise<EntryRow[]>;
  recentEntries(limit: number): Promise<EntryRow[]>;
  /** Entries of the given types, the most recently changed first: what a link may point to. */
  entriesOfTypes(typeIds: string[], limit: number): Promise<EntryRow[]>;
  entrySpaces(entryIds: string[]): Promise<Map<string, string[]>>;
  /**
   * Skills outside the trash, of spaces in use, the first created first, with their things to know
   * not checked yet: at most `limit` skills and `items` things to know each.
   */
  listSkills(limit: number, items: number): Promise<ContextSkill[]>;
  /** Every thing to know of a skill, in its order. */
  skillItems(skillId: string): Promise<StoredSkillItem[]>;
  /**
   * Files the capture: its session at once, the proposals the settings let the AI apply, and the
   * others waiting.
   */
  fileWithAi(input: FileWithAiInput): Promise<FiledCapture>;
  logUsage(record: AiUsageRecord): Promise<void>;
  /** The AI profile in short (spec 8.7): the levels of the skills, then the user's notes. */
  getProfile(): Promise<string>;
  /** Fields the user refused to add: they are not proposed again. */
  refusedFields(): Promise<Array<{ type_id: string; label: string }>>;
  getEntry(id: string): Promise<StoredEntry | null>;
  entryLinks(id: string): Promise<StoredLink[]>;
  /** Stores what the AI proposes about an entry; the settings may apply some at once. */
  storeEntryProposals(
    entryId: string,
    kind: EntryProposalsKind,
    proposals: ProposalInput[],
  ): Promise<EntryAiResponse>;
}

export type StoreErrorCode =
  'not_found' | 'capture_filed' | 'capture_changed' | 'needs_a_space' | 'unknown';

export class StoreError extends Error {
  readonly code: StoreErrorCode;

  constructor(code: StoreErrorCode, message: string = code) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
  }
}

interface DbError {
  code?: string;
  message: string;
  hint?: string | null;
}

const RULE_HINTS: ReadonlySet<string> = new Set([
  'capture_filed',
  'capture_changed',
  'needs_a_space',
]);

function toStoreError(error: DbError): StoreError {
  if (error.code === '23514' && error.hint && RULE_HINTS.has(error.hint)) {
    return new StoreError(error.hint as StoreErrorCode, error.message);
  }
  if (error.code === 'P0002' || error.code === '22P02') {
    return new StoreError('not_found', error.message);
  }
  return new StoreError('unknown', error.message);
}

function data<T>(result: { data: T | null; error: DbError | null }): T {
  if (result.error) throw toStoreError(result.error);
  if (result.data === null) throw new StoreError('unknown', 'empty response');
  return result.data;
}

function readFields(value: Json): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
}

function toEntryRow(row: {
  id: string;
  type_id: string;
  title: string;
  fields: Json;
  updated_at: string;
}): EntryRow {
  return {
    id: row.id,
    type_id: row.type_id,
    title: row.title,
    fields: readFields(row.fields),
    updated_at: row.updated_at,
  };
}

/** Values written here are JSON already: Tiptap documents, field values, previews. */
function toJson(value: unknown): Json {
  return value as Json;
}

export function createSupabaseStore(config: ApiConfig, accessToken: string): LibrarianStore {
  const supabase: SupabaseClient<Database> = createClient<Database>(
    config.SUPABASE_URL,
    config.SUPABASE_PUBLISHABLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    },
  );

  return {
    async getCapture(id) {
      const result = await supabase
        .from('captures')
        .select('id, raw_text, status')
        .eq('id', id)
        .maybeSingle();
      if (result.error) throw toStoreError(result.error);
      return result.data;
    },

    async listSpaces() {
      return data(
        await supabase
          .from('spaces')
          .select('id, name, description')
          .is('archived_at', null)
          .order('position')
          .order('created_at'),
      );
    },

    async listTypes() {
      const types = data(
        await supabase
          .from('entry_types')
          .select('id, name, fields, type_spaces(space_id)')
          .is('system_kind', null)
          .order('created_at'),
      );
      return types.map((type) => ({
        id: type.id,
        name: type.name,
        fields: parseFieldDefs(type.fields),
        space_ids: type.type_spaces.map((link) => link.space_id),
      }));
    },

    async searchEntries(query, { limit, any }) {
      const rows = data(
        await supabase.rpc('search_entries', { p_query: query, p_limit: limit, p_any: any }),
      );
      return rows.map(toEntryRow);
    },

    async recentEntries(limit) {
      const rows = data(
        await supabase
          .from('entries')
          .select('id, type_id, title, fields, updated_at, entry_types!inner(system_kind)')
          .is('entry_types.system_kind', null)
          .is('deleted_at', null)
          .order('updated_at', { ascending: false })
          .limit(limit),
      );
      return rows.map(toEntryRow);
    },

    async entriesOfTypes(typeIds, limit) {
      if (typeIds.length === 0) return [];
      const rows = data(
        await supabase
          .from('entries')
          .select('id, type_id, title, fields, updated_at, entry_types!inner(system_kind)')
          .is('entry_types.system_kind', null)
          .is('deleted_at', null)
          .in('type_id', typeIds)
          .order('updated_at', { ascending: false })
          .limit(limit),
      );
      return rows.map(toEntryRow);
    },

    async entrySpaces(entryIds) {
      const spaces = new Map<string, string[]>();
      if (entryIds.length === 0) return spaces;
      const rows = data(
        await supabase.from('entry_spaces').select('entry_id, space_id').in('entry_id', entryIds),
      );
      for (const row of rows) {
        spaces.set(row.entry_id, [...(spaces.get(row.entry_id) ?? []), row.space_id]);
      }
      return spaces;
    },

    async listSkills(limit, itemsPerSkill) {
      const [skills, spaces] = await Promise.all([
        supabase.rpc('list_skills'),
        supabase.from('spaces').select('id').is('archived_at', null),
      ]);
      const inUse = new Set(data(spaces).map((space) => space.id));
      const kept = data(skills)
        .map((skill) => ({ ...skill, space_ids: skill.space_ids.filter((id) => inUse.has(id)) }))
        .filter((skill) => skill.space_ids.length > 0)
        .slice(0, limit);
      if (kept.length === 0) return [];
      const items = data(
        await supabase
          .from('skill_items')
          .select('id, skill_id, label')
          .in(
            'skill_id',
            kept.map((skill) => skill.id),
          )
          .eq('done', false)
          .order('position')
          .order('created_at'),
      );
      return kept.map((skill) => ({
        id: skill.id,
        title: skill.title,
        space_ids: skill.space_ids,
        items: items
          .filter((item) => item.skill_id === skill.id)
          .slice(0, itemsPerSkill)
          .map((item) => ({ id: item.id, label: item.label })),
      }));
    },

    async skillItems(skillId) {
      return data(
        await supabase
          .from('skill_items')
          .select('id, label, done')
          .eq('skill_id', skillId)
          .order('position')
          .order('created_at'),
      );
    },

    async fileWithAi({ captureId, rawText, session, proposals }) {
      const sessionId = data(
        await supabase.rpc('file_capture_with_ai', {
          p_capture_id: captureId,
          p_raw_text: rawText,
          p_session: toJson(session),
          p_proposals: toJson(proposals),
        }),
      );
      const pending = await supabase
        .from('ai_proposals')
        .select('id', { count: 'exact', head: true })
        .eq('capture_id', captureId)
        .eq('status', 'pending');
      if (pending.error) throw toStoreError(pending.error);
      return { sessionId, pending: pending.count ?? 0 };
    },

    async logUsage(record) {
      const result = await supabase.from('ai_usage').insert({
        feature: record.feature,
        model: record.model,
        input_tokens: Math.max(0, Math.round(record.inputTokens)),
        output_tokens: Math.max(0, Math.round(record.outputTokens)),
        ok: record.ok,
      });
      if (result.error) throw toStoreError(result.error);
    },

    async getProfile() {
      // The levels are written from the skills as they are now (spec 8.7), then the user's notes.
      const [profile, spaces, skills] = await Promise.all([
        supabase.from('ai_profile').select('notes').maybeSingle(),
        supabase.from('spaces').select('id, name').order('position').order('created_at'),
        supabase.rpc('list_skills'),
      ]);
      if (profile.error) throw toStoreError(profile.error);
      const levels = profileFromSkills(
        data(spaces),
        data(skills).map((skill) => ({
          title: skill.title,
          level: readSkillLevel(readFields(skill.fields)),
          space_ids: skill.space_ids,
        })),
      );
      return [levels, profile.data?.notes ?? '']
        .map((part) => part.trim())
        .filter((part) => part !== '')
        .join('\n');
    },

    async refusedFields() {
      const rows = data(
        await supabase
          .from('ai_proposals')
          .select('payload')
          .eq('op', 'add_field')
          .eq('status', 'rejected')
          .order('created_at', { ascending: false })
          .limit(100),
      );
      return rows.flatMap(({ payload }) => {
        const value = readFields(payload);
        const field = readFields(toJson(value.field));
        return typeof value.type_id === 'string' && typeof field.label === 'string'
          ? [{ type_id: value.type_id, label: field.label }]
          : [];
      });
    },

    async getEntry(id) {
      const result = await supabase
        .from('entries')
        .select(
          'id, type_id, title, fields, content, content_text, deleted_at, ' +
            'entry_types!inner(name, system_kind, fields), entry_spaces(space_id)',
        )
        .eq('id', id)
        .maybeSingle();
      if (result.error) throw toStoreError(result.error);
      const row = result.data as unknown as {
        id: string;
        type_id: string;
        title: string;
        fields: Json;
        content: Json;
        content_text: string;
        deleted_at: string | null;
        entry_types: { name: string; system_kind: string | null; fields: Json };
        entry_spaces: { space_id: string }[];
      } | null;
      if (!row) return null;
      return {
        id: row.id,
        type_id: row.type_id,
        title: row.title,
        fields: readFields(row.fields),
        content: row.content,
        content_text: row.content_text,
        deleted_at: row.deleted_at,
        type_name: row.entry_types.name,
        system_kind: row.entry_types.system_kind,
        type_fields: parseFieldDefs(row.entry_types.fields),
        space_ids: row.entry_spaces.map((link) => link.space_id),
      };
    },

    async entryLinks(id) {
      const rows = data(await supabase.rpc('entry_links', { p_entry_id: id }));
      return rows.map((row) => ({
        entry_id: row.entry_id,
        kind: row.kind,
        outgoing: row.outgoing,
        title: row.title,
        type_id: row.type_id,
        fields: readFields(row.fields),
        excerpt: row.excerpt,
      }));
    },

    async storeEntryProposals(entryId, kind, proposals) {
      const result = data(
        await supabase.rpc('store_entry_proposals', {
          p_entry_id: entryId,
          p_kind: kind,
          p_proposals: toJson(proposals),
        }),
      );
      return entryAiResponseSchema.parse(result);
    },
  };
}
