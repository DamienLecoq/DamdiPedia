import {
  parseFieldDefs,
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

export interface LibrarianStore {
  getCapture(id: string): Promise<StoredCapture | null>;
  /** Spaces in use, archived ones left out. */
  listSpaces(): Promise<ContextSpace[]>;
  /** The user's own types (not the system ones), with the spaces they are used in. */
  listTypes(): Promise<ContextType[]>;
  searchEntries(query: string, options: { limit: number; any: boolean }): Promise<EntryRow[]>;
  recentEntries(limit: number): Promise<EntryRow[]>;
  entrySpaces(entryIds: string[]): Promise<Map<string, string[]>>;
  /** Files the capture: its session at once, the proposals waiting. Returns the session id. */
  fileWithAi(input: FileWithAiInput): Promise<string>;
  logUsage(record: AiUsageRecord): Promise<void>;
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

    async fileWithAi({ captureId, rawText, session, proposals }) {
      return data(
        await supabase.rpc('file_capture_with_ai', {
          p_capture_id: captureId,
          p_raw_text: rawText,
          p_session: toJson(session),
          p_proposals: toJson(proposals),
        }),
      );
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
  };
}
