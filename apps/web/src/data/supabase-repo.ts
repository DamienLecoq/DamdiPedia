import {
  entryTypeSchema,
  spaceSchema,
  type Database,
  type Json,
  type TablesUpdate,
} from '@damdipedia/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  RepoError,
  type EntryDetail,
  type EntryPatch,
  type Repo,
  type RepoErrorCode,
  type SpacePatch,
  type TypeInput,
} from './repo';

type Client = SupabaseClient<Database>;

const SPACE_COLUMNS =
  'id, name, icon, color, description, position, archived_at, created_at, updated_at';
const TYPE_COLUMNS = 'id, name, icon, color, system_kind, fields, display, created_at, updated_at';
const ENTRY_COLUMNS =
  'id, type_id, title, fields, content, content_text, deleted_at, created_at, updated_at';

interface DbError {
  code?: string;
  message: string;
  hint?: string | null;
}

type CodeOverrides = Partial<Record<string, RepoErrorCode>>;

const DB_CODES: Record<string, RepoErrorCode> = {
  needs_a_space: 'needs_a_space',
  '23514': 'invalid',
  '23503': 'invalid',
  '23505': 'invalid',
  '22P02': 'invalid',
  P0002: 'not_found',
  PGRST116: 'not_found',
};

/**
 * The code of a database error: its SQLSTATE, or `needs_a_space` for the check_violation that the
 * entry functions raise (with that hint), unlike the CHECK constraints of the tables.
 */
function dbCode(error: DbError): string {
  if (error.code === '23514' && error.hint === 'needs_a_space') return 'needs_a_space';
  return error.code ?? '';
}

/** Postgres and PostgREST codes the screens can explain. */
function toRepoError(error: DbError, overrides: CodeOverrides = {}): RepoError {
  const code = dbCode(error);
  const mapped = overrides[code] ?? DB_CODES[code];
  if (mapped) return new RepoError(mapped, error.message);
  if (/fetch|network|load failed/i.test(error.message))
    return new RepoError('network', error.message);
  return new RepoError('unknown', error.message);
}

function ok(result: { error: DbError | null }, overrides?: CodeOverrides): void {
  if (result.error) throw toRepoError(result.error, overrides);
}

function data<T>(result: { data: T | null; error: DbError | null }, overrides?: CodeOverrides): T {
  ok(result, overrides);
  if (result.data === null) throw new RepoError('unknown', 'empty response');
  return result.data;
}

/** A write that matched no row: the row does not exist, or belongs to another account. */
function found(rows: unknown[]): void {
  if (rows.length === 0) throw new RepoError('not_found');
}

/** Values written here come from JSON-safe sources: Tiptap documents and field values. */
function toJson(value: unknown): NonNullable<Json> {
  return value as NonNullable<Json>;
}

function readFields(value: Json): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
}

export function createSupabaseRepo(supabase: Client): Repo {
  return {
    async listSpaces() {
      const rows = data(
        await supabase.from('spaces').select(SPACE_COLUMNS).order('position').order('created_at'),
      );
      return rows.map((row) => spaceSchema.parse(row));
    },

    async createSpace(input) {
      const last = data(
        await supabase
          .from('spaces')
          .select('position')
          .order('position', { ascending: false })
          .limit(1),
      );
      const position = (last[0]?.position ?? 0) + 1;
      const row = data(
        await supabase
          .from('spaces')
          .insert({ ...input, position })
          .select(SPACE_COLUMNS)
          .single(),
      );
      return spaceSchema.parse(row);
    },

    async updateSpace(id, patch: SpacePatch) {
      const { archived, ...fields } = patch;
      const update: TablesUpdate<'spaces'> = { ...fields };
      if (archived !== undefined) update.archived_at = archived ? new Date().toISOString() : null;
      const row = data(
        await supabase.from('spaces').update(update).eq('id', id).select(SPACE_COLUMNS).single(),
      );
      return spaceSchema.parse(row);
    },

    async deleteSpace(id) {
      found(
        data(await supabase.from('spaces').delete().eq('id', id).select('id'), {
          needs_a_space: 'space_not_empty',
        }),
      );
    },

    async listTypes() {
      const rows = data(
        await supabase.from('entry_types').select(TYPE_COLUMNS).order('created_at'),
      );
      return rows.map((row) => entryTypeSchema.parse(row));
    },

    async createType(input: TypeInput) {
      const row = data(
        await supabase
          .from('entry_types')
          .insert({ name: input.name, icon: input.icon, fields: toJson(input.fields) })
          .select(TYPE_COLUMNS)
          .single(),
      );
      return entryTypeSchema.parse(row);
    },

    async updateType(id, patch) {
      const update: TablesUpdate<'entry_types'> = {};
      if (patch.name !== undefined) update.name = patch.name;
      if (patch.icon !== undefined) update.icon = patch.icon;
      if (patch.fields !== undefined) update.fields = toJson(patch.fields);
      const row = data(
        await supabase
          .from('entry_types')
          .update(update)
          .eq('id', id)
          .select(TYPE_COLUMNS)
          .single(),
      );
      return entryTypeSchema.parse(row);
    },

    async deleteType(id) {
      // System types are protected by RLS: deleting one matches no row.
      found(
        data(await supabase.from('entry_types').delete().eq('id', id).select('id'), {
          '23503': 'type_in_use',
        }),
      );
    },

    async listTypeSpaces() {
      return data(await supabase.from('type_spaces').select('type_id, space_id'));
    },

    async setSpaceTypes(spaceId, typeIds) {
      if (typeIds.length > 0) {
        ok(
          await supabase.from('type_spaces').upsert(
            typeIds.map((typeId) => ({ type_id: typeId, space_id: spaceId })),
            { onConflict: 'type_id,space_id', ignoreDuplicates: true },
          ),
        );
      }
      let removal = supabase.from('type_spaces').delete().eq('space_id', spaceId);
      if (typeIds.length > 0) removal = removal.not('type_id', 'in', `(${typeIds.join(',')})`);
      ok(await removal);
    },

    async listSpaceEntries(spaceId) {
      const rows = data(
        await supabase
          .from('entries')
          .select('id, type_id, title, updated_at, entry_spaces!inner(space_id)')
          .eq('entry_spaces.space_id', spaceId)
          .is('deleted_at', null)
          .order('updated_at', { ascending: false }),
      );
      return rows.map(({ id, type_id, title, updated_at }) => ({ id, type_id, title, updated_at }));
    },

    async getEntry(id) {
      const result = await supabase
        .from('entries')
        .select(`${ENTRY_COLUMNS}, entry_spaces(space_id)`)
        .eq('id', id)
        .maybeSingle();
      // A malformed id in the address reads as a missing entry.
      if (result.error?.code === '22P02') return null;
      ok(result);
      if (!result.data) return null;
      const { entry_spaces, fields, ...rest } = result.data;
      const detail: EntryDetail = {
        ...rest,
        fields: readFields(fields),
        space_ids: entry_spaces.map((link) => link.space_id),
      };
      return detail;
    },

    async createEntry({ typeId, spaceIds, title = '' }) {
      return data(
        await supabase.rpc('create_entry', {
          p_type_id: typeId,
          p_space_ids: spaceIds,
          p_title: title,
        }),
      );
    },

    async updateEntry(id, patch: EntryPatch) {
      const update: TablesUpdate<'entries'> = {};
      if (patch.title !== undefined) update.title = patch.title;
      if (patch.fields !== undefined) update.fields = toJson(patch.fields);
      if (patch.content !== undefined) update.content = toJson(patch.content);
      if (patch.content_text !== undefined) update.content_text = patch.content_text;
      found(data(await supabase.from('entries').update(update).eq('id', id).select('id')));
    },

    async setEntrySpaces(id, spaceIds) {
      ok(await supabase.rpc('set_entry_spaces', { p_entry_id: id, p_space_ids: spaceIds }));
    },

    async trashEntry(id) {
      found(
        data(
          await supabase
            .from('entries')
            .update({ deleted_at: new Date().toISOString() })
            .eq('id', id)
            .select('id'),
        ),
      );
    },
  };
}
