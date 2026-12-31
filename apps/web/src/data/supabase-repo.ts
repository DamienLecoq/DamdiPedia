import {
  aiPreferencesSchema,
  aiProposalSchema,
  aiUsageTodaySchema,
  captureSchema,
  entryTypeSchema,
  defaultViewOf,
  spaceSchema,
  type Space,
  type Database,
  type ExportTable,
  type Json,
  type NewCaptureFile,
  type ProposalEdit,
  type TablesUpdate,
  type TranscriptSegment,
  validationPolicySchema,
  addedFileType,
  readLinkPreview,
  EXTRACT_STATUSES,
  ADDED_FILE_KINDS,
  MAX_FILE_BYTES,
  EMPTY_VIEW_CONFIG,
  viewSchema,
  readWidgets,
  widgetsSchema,
  aiActionDraftSchema,
  automationDraftSchema,
  AUTOMATION_TRIGGERS,
  BUILTIN_AUTOMATIONS,
  type Automation,
  type AutomationValue,
  ACTION_PERIODS,
  AI_ACTION_OUTPUTS,
  BUILTIN_ACTIONS,
  MEMORY_MODES,
  type AiAction,
  emptyExportTables,
  exportRow,
  EXPORT_PAGE_SIZE,
  EXPORT_TABLE_KEYS,
  EXPORT_TABLES,
  readSkillLevel,
  playlistImportSchema,
  videoImportSchema,
  sourcePathAppliedSchema,
  docToText,
  textToDoc,
  LESSON_FIELDS,
  daysDataSchema,
} from '@damdipedia/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FileApi } from './file-api';
import {
  bySessionDate,
  readActor,
  readSnapshot,
  readGoal,
  readNextStepSettings,
  readTraining,
  RepoError,
  sessionSummary,
  type EntryDetail,
  type EntryFile,
  type EntryLink,
  type EntryPatch,
  type ImportCounts,
  type ItemResource,
  type SkillItem,
  type Repo,
  type RepoErrorCode,
  type SpacePatch,
  type Transcript,
  type TypeInput,
} from './repo';

type Client = SupabaseClient<Database>;

const SPACE_COLUMNS =
  'id, name, icon, color, description, notebook_url, training_formats, settings, position, archived_at, created_at, updated_at';
const TYPE_COLUMNS =
  'id, name, icon, color, system_kind, app, fields, display, template, created_at, updated_at';
const ENTRY_COLUMNS =
  'id, type_id, title, fields, content, content_text, raw_text, deleted_at, created_at, updated_at';
const VIEW_COLUMNS =
  'id, space_id, type_id, name, layout, config, position, created_at, updated_at';
const FILE_COLUMNS =
  'id, entry_id, name, kind, mime, size_bytes, path, extract_status, page_count, created_at';
/** The day a level was chosen, as set_skill_level keeps it. */
function readSetAt(fields: Record<string, unknown>): string | null {
  const day = fields.level_set_at;
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

const SKILL_ITEM_COLUMNS =
  'id, skill_id, label, position, done, done_at, evidence_entry_id, created_at, ' +
  'resources:skill_item_resources(position, page, start_s, ' +
  'entry:entries!skill_item_resources_entry_fkey(id, title, fields, deleted_at), ' +
  'file:files!skill_item_resources_file_fkey(id, name, kind), ' +
  'transcript:transcripts!skill_item_resources_transcript_fkey(id, name))';

const TRANSCRIPT_COLUMNS =
  'id, entry_id, name, source_kind, source_ref, language, duration_s, done_s, status, created_at';

/** A thing to know as read with SKILL_ITEM_COLUMNS. */
interface SkillItemRow {
  id: string;
  skill_id: string;
  label: string;
  position: number;
  done: boolean;
  done_at: string | null;
  evidence_entry_id: string | null;
  created_at: string;
  resources: {
    position: number;
    page: number | null;
    start_s: number | null;
    entry: { id: string; title: string; fields: Json; deleted_at: string | null } | null;
    file: { id: string; name: string; kind: string } | null;
    transcript: { id: string; name: string } | null;
  }[];
}

function readTranscript(row: {
  id: string;
  entry_id: string;
  name: string;
  source_kind: string;
  source_ref: string | null;
  language: string | null;
  duration_s: number;
  done_s: number;
  status: string;
  created_at: string;
}): Transcript {
  return {
    ...row,
    source_kind:
      row.source_kind === 'audio' || row.source_kind === 'youtube' ? row.source_kind : 'mp4',
    status: row.status === 'done' ? 'done' : 'pending',
  };
}

function readSkillItem(row: SkillItemRow): SkillItem {
  const { resources, ...item } = row;
  return {
    ...item,
    resources: [...resources]
      .sort((a, b) => a.position - b.position)
      .flatMap(({ entry, file, page, transcript, start_s }): ItemResource[] => {
        if (!entry || entry.deleted_at !== null) return [];
        const seen = readFields(entry.fields)[LESSON_FIELDS.seen];
        return [
          {
            entry_id: entry.id,
            title: entry.title,
            seen: typeof seen === 'boolean' ? seen : null,
            file_id: file?.id ?? null,
            file_name: file?.name ?? null,
            file_kind: file?.kind ?? null,
            page: file ? page : null,
            transcript_id: transcript?.id ?? null,
            transcript_name: transcript?.name ?? null,
            start_s: transcript ? start_s : null,
          },
        ];
      }),
  };
}
/** The bucket a file's row names: its content is in R2 now, behind the `api` Worker. */
const FILE_BUCKET = 'files';
/** Calls to move the old files when the app opens: 5 files each, 100 at most. */
const MOVE_ROUNDS = 20;
/** Segments of a transcript read per call: the API's limit. */
const SEGMENTS_PER_READ = 1000;
/** Pages of a file saved per call: a long PDF goes in parts. */
const PAGES_PER_CALL = 200;
const CAPTURE_COLUMNS = 'id, raw_text, mode, status, session_entry_id, created_at, updated_at';
const CAPTURE_FILE_COLUMNS =
  'id, capture_id, entry_id, name, kind, mime, size_bytes, path, created_at';

/** The rows of the files joined to a capture, as create_capture and update_capture take them. */
function captureFileRows(files: readonly NewCaptureFile[]): Json {
  return files.map(({ id, name, mime, size_bytes, kind }) => ({
    id,
    name,
    mime,
    size_bytes,
    kind,
  }));
}
const PROPOSAL_COLUMNS =
  'id, capture_id, subject_entry_id, op, target_entry_id, payload, preview, reason, quote, position, status, result';
/** Statuses of the captures that wait in "À ranger". */
const PENDING = ['new', 'proposed'];

interface DbError {
  code?: string;
  message: string;
  hint?: string | null;
}

type CodeOverrides = Partial<Record<string, RepoErrorCode>>;

const DB_CODES: Record<string, RepoErrorCode> = {
  needs_a_space: 'needs_a_space',
  capture_filed: 'capture_filed',
  proposal_decided: 'proposal_decided',
  entry_changed: 'entry_changed',
  link_loop: 'link_loop',
  other_account: 'other_account',
  training_done: 'training_done',
  capture_not_filed: 'invalid',
  '23514': 'invalid',
  '23503': 'invalid',
  '23505': 'invalid',
  '22P02': 'invalid',
  '22023': 'invalid',
  P0002: 'not_found',
  PGRST116: 'not_found',
};

/** Hints of the check_violations raised on purpose by the functions and triggers of the base. */
const RULE_HINTS = new Set([
  'needs_a_space',
  'capture_filed',
  'capture_not_filed',
  'proposal_decided',
  'entry_changed',
  'link_loop',
  'other_account',
  'training_done',
]);

/**
 * The code of a database error: its SQLSTATE, or the hint of a check_violation raised on purpose
 * (`needs_a_space`…), unlike the CHECK constraints of the tables.
 */
function dbCode(error: DbError): string {
  if (error.code === '23514' && error.hint && RULE_HINTS.has(error.hint)) return error.hint;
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

/** The file a stored path names: `<owner id>/<file id>`. */
function fileIdOf(path: string): string {
  return path.slice(path.indexOf('/') + 1);
}

/** The base refuses NUL characters, which some PDFs hold. */
function withoutNul(text: string): string {
  return text.replace(/\0/g, '');
}

function readFile(row: {
  id: string;
  entry_id: string;
  name: string;
  kind: string;
  mime: string | null;
  size_bytes: number | null;
  path: string;
  extract_status: string;
  page_count: number | null;
  created_at: string;
}): EntryFile {
  return {
    ...row,
    kind: oneOf(ADDED_FILE_KINDS, row.kind, 'pdf'),
    extract_status: oneOf(EXTRACT_STATUSES, row.extract_status, 'failed'),
  };
}

function oneOf<T extends string>(values: readonly T[], value: string, fallback: T): T {
  return (values as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** A space as read: its settings give the view its page opens on (plan, line 56). */
function spaceFromRow(row: unknown): Space {
  if (typeof row !== 'object' || row === null) return spaceSchema.parse(row);
  const settings = 'settings' in row ? row.settings : undefined;
  return spaceSchema.parse({ ...row, default_view_id: defaultViewOf(settings) });
}

/** Values written here come from JSON-safe sources: Tiptap documents and field values. */
function toJson(value: unknown): NonNullable<Json> {
  return value as NonNullable<Json>;
}

const ACTION_COLUMNS =
  'id, name, icon, instruction, target, type_id, space_id, period_days, knowledge, output, result_type_id, builtin, hidden, position';

/** An action as stored; a value the app does not know takes its usual one. */
function actionOf(row: {
  id: string;
  name: string;
  icon: string | null;
  instruction: string;
  target: string;
  type_id: string | null;
  space_id: string | null;
  period_days: number | null;
  knowledge: string;
  output: string;
  result_type_id: string | null;
  builtin: string | null;
  hidden: boolean;
  position: number;
}): AiAction {
  return {
    ...row,
    knowledge: MEMORY_MODES.find((mode) => mode === row.knowledge) ?? 'base',
    output: AI_ACTION_OUTPUTS.find((output) => output === row.output) ?? 'answer',
    target: row.target === 'space' ? 'space' : 'entry',
    period_days: ACTION_PERIODS.find((days) => days === row.period_days) ?? null,
    builtin: BUILTIN_ACTIONS.find((key) => key === row.builtin) ?? null,
  };
}

const AUTOMATION_COLUMNS =
  'id, type_id, trigger, when_field, when_value, field, value, only_from, builtin, hidden, position';

function automationValue(value: Json | null): AutomationValue | null {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? value
    : null;
}

/** A rule as stored; a value the app does not know reads as none. */
function automationOf(row: {
  id: string;
  type_id: string;
  trigger: string;
  when_field: string | null;
  when_value: Json | null;
  field: string;
  value: Json;
  only_from: Json | null;
  builtin: string | null;
  hidden: boolean;
  position: number;
}): Automation {
  return {
    ...row,
    trigger: AUTOMATION_TRIGGERS.find((trigger) => trigger === row.trigger) ?? 'worked_on',
    when_value: automationValue(row.when_value),
    value: automationValue(row.value) ?? '',
    only_from: Array.isArray(row.only_from) ? row.only_from.map(automationValue) : null,
    builtin: BUILTIN_AUTOMATIONS.find((key) => key === row.builtin) ?? null,
  };
}

function readFields(value: Json): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
}

/** `files`: the stored contents of the files, through the `api` Worker (R2). */
export function createSupabaseRepo(supabase: Client, files: FileApi): Repo {
  /** Deletes the stored content of the files that went (see Repo.cleanUpFiles). */
  function cleanUpFiles(): Promise<number> {
    return files.cleanUp();
  }

  return {
    async listSpaces() {
      const rows = data(
        await supabase.from('spaces').select(SPACE_COLUMNS).order('position').order('created_at'),
      );
      return rows.map((row) => spaceFromRow(row));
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
      return spaceFromRow(row);
    },

    async updateSpace(id, patch: SpacePatch) {
      const { archived, ...fields } = patch;
      const update: TablesUpdate<'spaces'> = { ...fields };
      if (archived !== undefined) update.archived_at = archived ? new Date().toISOString() : null;
      const row = data(
        await supabase.from('spaces').update(update).eq('id', id).select(SPACE_COLUMNS).single(),
      );
      return spaceFromRow(row);
    },

    async setDefaultView(spaceId, viewId) {
      // The other settings stay as they are.
      const rows = data(await supabase.from('spaces').select('settings').eq('id', spaceId));
      found(rows);
      const current = rows[0]?.settings;
      const settings =
        typeof current === 'object' && current !== null && !Array.isArray(current) ? current : {};
      const row = data(
        await supabase
          .from('spaces')
          .update({ settings: { ...settings, default_view_id: viewId } })
          .eq('id', spaceId)
          .select(SPACE_COLUMNS)
          .single(),
      );
      return spaceFromRow(row);
    },

    async deleteSpace(id) {
      found(
        data(await supabase.from('spaces').delete().eq('id', id).select('id'), {
          needs_a_space: 'space_not_empty',
        }),
      );
    },

    async createSpaceWithTypes({ space, types, typeIds, views, skills = [] }) {
      const id = data(
        await supabase.rpc('create_space_with_types', {
          p_space: toJson(space),
          p_types: toJson(types),
          p_type_ids: typeIds,
          p_views: toJson(
            views.map((view) => ({
              name: view.name.trim(),
              layout: view.layout,
              type_id: view.typeId,
              config: view.config,
            })),
          ),
          p_skills: toJson(
            skills.map((skill) => ({
              id: skill.id,
              title: skill.title.trim(),
              items: skill.items,
              part_of: skill.partOf,
              after: skill.after,
            })),
          ),
        }),
      );
      const row = data(await supabase.from('spaces').select(SPACE_COLUMNS).eq('id', id).single());
      return spaceFromRow(row);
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
          .insert({
            name: input.name,
            icon: input.icon,
            fields: toJson(input.fields),
            template: input.template ? toJson(input.template) : null,
          })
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
      if (patch.template !== undefined) {
        update.template = patch.template ? toJson(patch.template) : null;
      }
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
          .select(
            'id, type_id, title, fields, created_at, updated_at, entry_spaces!inner(space_id), entry_types!inner(system_kind)',
          )
          .eq('entry_spaces.space_id', spaceId)
          .is('entry_types.system_kind', null)
          .is('deleted_at', null)
          .order('updated_at', { ascending: false }),
      );
      return rows.map(({ id, type_id, title, fields, created_at, updated_at }) => ({
        id,
        type_id,
        title,
        fields: readFields(fields),
        created_at,
        updated_at,
      }));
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
      const rows = data(
        await supabase.from('entries').update(update).eq('id', id).select('id, fields'),
      );
      found(rows);
      if (patch.fields === undefined) return readFields(rows[0]?.fields ?? {});
      // The rules of its type run after the change (the base's triggers): read what they left.
      const [stored] = data(await supabase.from('entries').select('fields').eq('id', id));
      return readFields(stored?.fields ?? rows[0]?.fields ?? {});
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

    async listTrash() {
      const rows = data(
        await supabase
          .from('entries')
          .select('id, type_id, title, fields, content_text, deleted_at')
          .not('deleted_at', 'is', null)
          .order('deleted_at', { ascending: false }),
      );
      return rows.map(({ deleted_at, fields, ...row }) => ({
        ...row,
        fields: readFields(fields),
        deleted_at: deleted_at ?? '',
      }));
    },

    async restoreEntry(id) {
      found(
        data(
          await supabase
            .from('entries')
            .update({ deleted_at: null })
            .eq('id', id)
            .not('deleted_at', 'is', null)
            .select('id'),
          { '22P02': 'not_found' },
        ),
      );
    },

    async deleteEntryForever(id) {
      found(
        data(
          await supabase
            .from('entries')
            .delete()
            .eq('id', id)
            .not('deleted_at', 'is', null)
            .select('id'),
          { '22P02': 'not_found' },
        ),
      );
      // Its files went with it: their content goes too.
      await cleanUpFiles().catch(() => 0);
    },

    async listVersions(entryId) {
      const rows = data(
        await supabase
          .from('entry_versions')
          .select('id, actor, reason, created_at, snapshot')
          .eq('entry_id', entryId)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(100),
        { '22P02': 'not_found' },
      );
      return rows.map((row) => ({
        ...row,
        actor: readActor(row.actor),
        snapshot: readSnapshot(row.snapshot),
      }));
    },

    async restoreVersion(versionId) {
      ok(await supabase.rpc('restore_entry_version', { p_version_id: versionId }), {
        '22P02': 'not_found',
      });
    },

    async applyKeptEdit(id, base, patch) {
      const result = data(
        await supabase.rpc('apply_kept_edit', {
          p_id: id,
          p_base: toJson(base),
          p_patch: toJson(patch),
        }),
        { '22P02': 'not_found' },
      );
      const answer = (typeof result === 'object' && result !== null ? result : {}) as Record<
        string,
        Json
      >;
      return { conflict: answer.conflict === true, fields: readFields(answer.fields ?? {}) };
    },

    async listPendingCaptures() {
      const rows = data(
        await supabase
          .from('captures')
          .select(CAPTURE_COLUMNS)
          .in('status', PENDING)
          .order('created_at', { ascending: false }),
      );
      return rows.map((row) => captureSchema.parse(row));
    },

    async createCapture(text, id, newFiles = []) {
      // Sent before, its answer lost on the way: the base returns the capture already there.
      const row = data(
        await supabase.rpc('create_capture', {
          p_id: id ?? crypto.randomUUID(),
          p_text: text,
          p_files: captureFileRows(newFiles),
        }),
      );
      return captureSchema.parse(row);
    },

    async updateCaptureText(id, text, newFiles = []) {
      const row = data(
        await supabase.rpc('update_capture', {
          p_id: id,
          p_text: text,
          p_files: captureFileRows(newFiles),
        }),
        { '22P02': 'not_found' },
      );
      return captureSchema.parse(row);
    },

    async storeCaptureFile(file, content) {
      // Sent before: the content is kept as it was.
      await files.put(file.id, content, file.mime);
      ok(
        await supabase
          .from('files')
          .update({ extract_status: file.kind === 'image' ? 'skipped' : 'pending' })
          .eq('id', file.id)
          .eq('extract_status', 'uploading'),
      );
    },

    async listCaptureFiles(captureIds) {
      if (captureIds.length === 0) return [];
      const rows = data(
        await supabase
          .from('files')
          .select(CAPTURE_FILE_COLUMNS)
          .in('capture_id', [...captureIds])
          .neq('extract_status', 'uploading')
          .order('created_at')
          .order('id'),
        { '22P02': 'not_found' },
      );
      return rows.flatMap((row) =>
        row.capture_id
          ? [
              {
                ...row,
                capture_id: row.capture_id,
                kind: oneOf(ADDED_FILE_KINDS, row.kind, 'image'),
              },
            ]
          : [],
      );
    },

    async discardCapture(id) {
      found(
        data(
          await supabase
            .from('captures')
            .update({ status: 'discarded' })
            .eq('id', id)
            .eq('status', 'new')
            .select('id'),
        ),
      );
      // Its files went with it (drop_discarded_capture_files): their contents follow.
      await cleanUpFiles().catch(() => 0);
    },

    async fileCaptureAsSession(id, { spaceId, date }) {
      return data(
        await supabase.rpc('file_capture_as_session', {
          p_capture_id: id,
          p_space_id: spaceId,
          p_date: date,
        }),
      );
    },

    async unfileCapture(id) {
      ok(await supabase.rpc('unfile_capture', { p_capture_id: id }));
    },

    async readDays(from, to, { texts = true } = {}) {
      return daysDataSchema.parse(
        data(
          await supabase.rpc('read_days', {
            p_from: from,
            p_to: to,
            // A day is the user's own, where they are.
            p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
            p_texts: texts,
          }),
        ),
      );
    },

    async saveDayNote(day, patch) {
      ok(
        await supabase.from('day_notes').upsert({ day, ...patch }, { onConflict: 'owner_id,day' }),
      );
    },

    async listSessions() {
      const rows = data(
        await supabase
          .from('entries')
          .select(
            'id, fields, content_text, created_at, entry_spaces(space_id), entry_types!inner(system_kind), files(id)',
          )
          .eq('entry_types.system_kind', 'session')
          .is('deleted_at', null)
          // Its first picture only (step 12).
          .eq('files.kind', 'image')
          .eq('files.extract_status', 'skipped')
          .order('created_at', { referencedTable: 'files' })
          .order('id', { referencedTable: 'files' })
          .limit(1, { referencedTable: 'files' }),
      );
      return rows
        .map((row) =>
          sessionSummary({
            id: row.id,
            fields: readFields(row.fields),
            content_text: row.content_text,
            space_ids: row.entry_spaces.map((link) => link.space_id),
            created_at: row.created_at,
            picture_id: row.files[0]?.id ?? null,
          }),
        )
        .sort(bySessionDate);
    },

    async listProposals(captureId) {
      const rows = data(
        await supabase
          .from('ai_proposals')
          .select(PROPOSAL_COLUMNS)
          .eq('capture_id', captureId)
          .order('position'),
      );
      return rows.map((row) => aiProposalSchema.parse(row));
    },

    async decideProposals(captureId, accepted, edits: Record<string, ProposalEdit>) {
      ok(
        await supabase.rpc('decide_proposals', {
          p_capture_id: captureId,
          p_accepted: accepted,
          p_edits: toJson(edits),
        }),
      );
    },

    async undoDecisions(captureId) {
      ok(await supabase.rpc('undo_decisions', { p_capture_id: captureId }));
    },

    async getAiProfileNotes() {
      const rows = data(await supabase.from('ai_profile').select('notes').limit(1));
      return rows[0]?.notes ?? '';
    },

    async saveAiProfileNotes(notes) {
      ok(await supabase.rpc('set_ai_profile_notes', { p_notes: notes }));
    },

    async getAiSettings() {
      const [row] = data(await supabase.from('user_settings').select('validation, ai').limit(1));
      if (!row) throw new RepoError('not_found', 'user settings');
      return {
        validation: validationPolicySchema.parse(row.validation),
        ai: aiPreferencesSchema.parse(row.ai),
      };
    },

    async saveAiSettings({ validation, ai }) {
      ok(
        await supabase.rpc('save_ai_settings', {
          ...(validation ? { p_validation: toJson(validation) } : {}),
          ...(ai ? { p_ai: toJson(ai) } : {}),
        }),
      );
    },

    async getNextStepSettings() {
      const [row] = data(await supabase.from('user_settings').select('ui').limit(1));
      if (!row) throw new RepoError('not_found', 'user settings');
      return readNextStepSettings(row.ui);
    },

    async saveNextStepSettings(settings) {
      ok(await supabase.rpc('save_ui_settings', { p_ui: toJson({ next_step: settings }) }));
    },

    async getAiUsageToday() {
      return aiUsageTodaySchema.parse(data(await supabase.rpc('ai_usage_today')));
    },

    async listProposalsById(ids) {
      if (ids.length === 0) return [];
      const rows = data(
        await supabase
          .from('ai_proposals')
          .select(PROPOSAL_COLUMNS)
          .in('id', ids)
          .order('position'),
      );
      return rows.map((row) => aiProposalSchema.parse(row));
    },

    async listEntryProposals(entryId) {
      const rows = data(
        await supabase
          .from('ai_proposals')
          .select(PROPOSAL_COLUMNS)
          .eq('subject_entry_id', entryId)
          .eq('status', 'pending')
          .order('position'),
        { '22P02': 'not_found' },
      );
      return rows.map((row) => aiProposalSchema.parse(row));
    },

    async decideEntryProposals(ids, accepted, edits: Record<string, ProposalEdit>) {
      ok(
        await supabase.rpc('decide_entry_proposals', {
          p_ids: ids,
          p_accepted: accepted,
          p_edits: toJson(edits),
        }),
      );
    },

    async undoEntryProposals(ids) {
      ok(await supabase.rpc('undo_entry_proposals', { p_ids: ids }));
    },

    async listEntryLinks(entryId) {
      const rows = data(await supabase.rpc('entry_links', { p_entry_id: entryId }), {
        '22P02': 'not_found',
      });
      return rows.map((row): EntryLink => ({ ...row, fields: readFields(row.fields) }));
    },

    async removeLink(relationId) {
      found(data(await supabase.from('relations').delete().eq('id', relationId).select('id')));
    },

    async findEntries(query, { exclude, typeId, limit } = {}) {
      return data(
        await supabase.rpc('find_entries', {
          p_query: query,
          ...(limit !== undefined && { p_limit: limit }),
          ...(exclude !== undefined && { p_exclude: exclude }),
          ...(typeId !== undefined && { p_type_id: typeId }),
        }),
        { '22P02': 'not_found' },
      );
    },

    async linkEntries(fromId, toId, kind) {
      return data(
        await supabase.rpc('link_entries', { p_from: fromId, p_to: toId, p_kind: kind }),
        { '22P02': 'not_found' },
      );
    },

    async searchAll(query, { spaceId, typeId, limit } = {}) {
      const rows = data(
        await supabase.rpc('search_all', {
          p_query: query,
          ...(spaceId !== undefined && { p_space_id: spaceId }),
          ...(typeId !== undefined && { p_type_id: typeId }),
          ...(limit !== undefined && { p_limit: limit }),
        }),
        { '22P02': 'not_found' },
      );
      return rows.map((row) => ({ ...row, fields: readFields(row.fields) }));
    },

    async listViews(spaceId) {
      const rows = data(
        await supabase
          .from('views')
          .select(VIEW_COLUMNS)
          .eq('space_id', spaceId)
          .order('position')
          .order('created_at'),
        { '22P02': 'not_found' },
      );
      return rows.map((row) => viewSchema.parse(row));
    },

    async createView({ spaceId, typeId, name, layout, config = EMPTY_VIEW_CONFIG }) {
      const last = data(
        await supabase
          .from('views')
          .select('position')
          .eq('space_id', spaceId)
          .order('position', { ascending: false })
          .limit(1),
        { '22P02': 'invalid' },
      );
      const row = data(
        await supabase
          .from('views')
          .insert({
            space_id: spaceId,
            type_id: typeId,
            name: name.trim(),
            layout,
            config: toJson(config),
            position: (last[0]?.position ?? 0) + 1,
          })
          .select(VIEW_COLUMNS)
          .single(),
      );
      return viewSchema.parse(row);
    },

    async updateView(id, { name, config }) {
      const rows = data(
        await supabase
          .from('views')
          .update({
            ...(name !== undefined && { name: name.trim() }),
            ...(config !== undefined && { config: toJson(config) }),
          })
          .eq('id', id)
          .select(VIEW_COLUMNS),
        { '22P02': 'not_found' },
      );
      found(rows);
      return viewSchema.parse(rows[0]);
    },

    async deleteView(id) {
      found(
        data(await supabase.from('views').delete().eq('id', id).select('id'), {
          '22P02': 'not_found',
        }),
      );
    },

    async listPlacements(viewId) {
      return data(
        await supabase
          .from('tierlist_placements')
          .select('view_id, entry_id, tier, rank')
          .eq('view_id', viewId)
          .order('rank')
          .order('entry_id'),
        { '22P02': 'not_found' },
      );
    },

    async placeEntries(viewId, placements) {
      if (placements.length === 0) return;
      ok(
        await supabase.from('tierlist_placements').upsert(
          placements.map(({ entry_id, tier, rank }) => ({ view_id: viewId, entry_id, tier, rank })),
          { onConflict: 'view_id,entry_id' },
        ),
        { '23503': 'not_found', '23514': 'invalid' },
      );
    },

    async unplaceEntries(viewId, entryIds) {
      if (entryIds.length === 0) return;
      ok(
        await supabase
          .from('tierlist_placements')
          .delete()
          .eq('view_id', viewId)
          .in('entry_id', entryIds),
      );
    },

    async getDashboard(spaceId) {
      const rows = supabase.from('dashboards').select('widgets');
      const result =
        spaceId === null
          ? await rows.is('space_id', null).maybeSingle()
          : await rows.eq('space_id', spaceId).maybeSingle();
      // No row: the dashboard was never changed.
      ok(result, { '22P02': 'not_found' });
      return result.data ? readWidgets(result.data.widgets) : null;
    },

    async saveDashboard(spaceId, widgets) {
      ok(
        await supabase
          .from('dashboards')
          .upsert(
            { space_id: spaceId, widgets: toJson(widgetsSchema.parse(widgets)) },
            { onConflict: 'owner_id,space_id' },
          ),
        { '23503': 'not_found', '22P02': 'not_found' },
      );
    },

    async listActions() {
      const rows = data(
        await supabase
          .from('ai_actions')
          .select(ACTION_COLUMNS)
          .order('position')
          .order('created_at'),
      );
      return rows.map(actionOf);
    },

    async saveAction({ id, builtin, draft }) {
      const parsed = aiActionDraftSchema.safeParse(draft);
      if (!parsed.success) throw new RepoError('invalid', parsed.error.message);
      const errors = { '23503': 'not_found', '23514': 'invalid', '22P02': 'not_found' } as const;
      const values = { ...parsed.data, hidden: false };
      const saved =
        builtin !== null
          ? await supabase
              .from('ai_actions')
              .upsert({ ...values, builtin }, { onConflict: 'owner_id,builtin' })
              .select(ACTION_COLUMNS)
              .single()
          : id !== null
            ? await supabase
                .from('ai_actions')
                .update(values)
                .eq('id', id)
                .select(ACTION_COLUMNS)
                .single()
            : await supabase
                .from('ai_actions')
                .insert({ ...values, position: Date.now() / 1000 })
                .select(ACTION_COLUMNS)
                .single();
      ok(saved, errors);
      if (!saved.data) throw new RepoError('not_found');
      return actionOf(saved.data);
    },

    async removeAction(action) {
      if (action.builtin === null) {
        found(data(await supabase.from('ai_actions').delete().eq('id', action.id).select('id')));
        return;
      }
      ok(
        await supabase.from('ai_actions').upsert(
          {
            builtin: action.builtin,
            name: action.name,
            instruction: action.instruction,
            target: action.target,
            type_id: action.type_id,
            space_id: action.space_id,
            period_days: action.period_days,
            knowledge: action.knowledge,
            output: action.output,
            result_type_id: action.result_type_id,
            hidden: true,
          },
          { onConflict: 'owner_id,builtin' },
        ),
      );
    },

    async listAutomations() {
      const rows = data(
        await supabase
          .from('automations')
          .select(AUTOMATION_COLUMNS)
          .order('position')
          .order('created_at'),
      );
      return rows.map(automationOf);
    },

    async saveAutomation({ id, builtin, draft }) {
      const parsed = automationDraftSchema.safeParse(draft);
      if (!parsed.success) throw new RepoError('invalid', parsed.error.message);
      const errors = { '23503': 'not_found', '23514': 'invalid', '22P02': 'not_found' } as const;
      const values = { ...parsed.data, hidden: false };
      const saved =
        builtin !== null
          ? await supabase
              .from('automations')
              .upsert({ ...values, builtin }, { onConflict: 'owner_id,builtin' })
              .select(AUTOMATION_COLUMNS)
              .single()
          : id !== null
            ? await supabase
                .from('automations')
                .update(values)
                .eq('id', id)
                .select(AUTOMATION_COLUMNS)
                .single()
            : await supabase
                .from('automations')
                .insert({ ...values, position: Date.now() / 1000 })
                .select(AUTOMATION_COLUMNS)
                .single();
      ok(saved, errors);
      if (!saved.data) throw new RepoError('not_found');
      return automationOf(saved.data);
    },

    async removeAutomation(rule) {
      if (rule.builtin === null) {
        found(data(await supabase.from('automations').delete().eq('id', rule.id).select('id')));
        return;
      }
      ok(
        await supabase.from('automations').upsert(
          {
            builtin: rule.builtin,
            type_id: rule.type_id,
            trigger: rule.trigger,
            when_field: rule.when_field,
            when_value: rule.when_value,
            field: rule.field,
            value: rule.value,
            only_from: rule.only_from,
            hidden: true,
          },
          { onConflict: 'owner_id,builtin' },
        ),
      );
    },

    async getEntryTitles(ids) {
      if (ids.length === 0) return [];
      const rows = data(
        await supabase.from('entries').select('id, title, type_id, deleted_at').in('id', ids),
      );
      return rows.map(({ id, title, type_id, deleted_at }) => ({
        id,
        title,
        type_id,
        deleted: deleted_at !== null,
      }));
    },

    async listEntryFiles(entryId) {
      const rows = data(
        await supabase
          .from('files')
          .select(FILE_COLUMNS)
          .eq('entry_id', entryId)
          .order('created_at')
          .order('id'),
        { '22P02': 'not_found' },
      );
      return rows.map((row) => readFile({ ...row, entry_id: row.entry_id ?? entryId }));
    },

    async addFile(entryId, file) {
      const type = addedFileType(file.name);
      if (!type || file.size > MAX_FILE_BYTES) throw new RepoError('file_refused');
      const { data: auth } = await supabase.auth.getSession();
      const ownerId = auth.session?.user.id;
      if (!ownerId) throw new RepoError('unknown', 'signed out');
      const id = crypto.randomUUID();
      const path = `${ownerId}/${id}`;
      ok(
        await supabase.from('files').insert({
          id,
          entry_id: entryId,
          bucket: FILE_BUCKET,
          path,
          name: file.name.trim().slice(0, 255),
          mime: type.contentType,
          size_bytes: file.size,
          kind: type.kind,
        }),
        { '23503': 'not_found', '22P02': 'not_found' },
      );
      try {
        await files.put(id, file, type.contentType);
      } catch (error) {
        // The row goes, and with it what may have been stored.
        await supabase.from('files').delete().eq('id', id);
        await cleanUpFiles().catch(() => 0);
        throw error;
      }
      const status = type.kind === 'image' ? 'skipped' : 'pending';
      const updated = data(
        await supabase
          .from('files')
          .update({ extract_status: status })
          .eq('id', id)
          .select(FILE_COLUMNS),
      );
      const [added] = updated;
      if (!added) throw new RepoError('not_found');
      return readFile({ ...added, entry_id: entryId });
    },

    async exportTables() {
      // Row level security keeps every table to the account's own rows.
      const untyped = supabase as unknown as SupabaseClient;
      const tables = emptyExportTables();
      for (const table of EXPORT_TABLES) {
        for (let from = 0; ; from += EXPORT_PAGE_SIZE) {
          let query = untyped.from(table).select('*');
          for (const column of EXPORT_TABLE_KEYS[table].order) query = query.order(column);
          const rows = data<Record<string, unknown>[]>(
            await query.range(from, from + EXPORT_PAGE_SIZE - 1),
          );
          tables[table].push(...rows.map(exportRow));
          if (rows.length < EXPORT_PAGE_SIZE) break;
        }
      }
      return tables;
    },

    async importBackup(mode, tables) {
      const result = data(
        await supabase.rpc('import_backup', {
          p_mode: mode,
          p_tables: tables as unknown as Json,
        }),
      );
      const counts: ImportCounts = {};
      if (result && typeof result === 'object' && !Array.isArray(result)) {
        for (const [table, count] of Object.entries(result)) {
          if (typeof count === 'number') counts[table as ExportTable] = count;
        }
      }
      return counts;
    },

    restoreFile(path, content, contentType) {
      // The Blob of a ZIP has no type: the Worker takes it from the file's row.
      return files.put(fileIdOf(path), content, contentType);
    },

    readFile(file) {
      return files.read(fileIdOf(file.path));
    },

    async saveFilePages(fileId, pages) {
      const parts = Math.max(1, Math.ceil(pages.length / PAGES_PER_CALL));
      for (let part = 0; part < parts; part += 1) {
        const start = part * PAGES_PER_CALL;
        ok(
          await supabase.rpc('save_file_pages', {
            p_file_id: fileId,
            p_start: start + 1,
            p_pages: pages.slice(start, start + PAGES_PER_CALL).map(withoutNul),
            p_last: part === parts - 1,
          }),
          { '22P02': 'not_found' },
        );
      }
    },

    async markFileFailed(fileId) {
      found(
        data(
          await supabase
            .from('files')
            .update({ extract_status: 'failed' })
            .eq('id', fileId)
            .select('id'),
          { '22P02': 'not_found' },
        ),
      );
    },

    async deleteFile(fileId) {
      found(
        data(await supabase.from('files').delete().eq('id', fileId).select('id'), {
          '22P02': 'not_found',
        }),
      );
      await cleanUpFiles().catch(() => 0);
    },

    async listTranscripts(entryId) {
      const rows = data(
        await supabase
          .from('transcripts')
          .select(TRANSCRIPT_COLUMNS)
          .eq('entry_id', entryId)
          .order('created_at')
          .order('id'),
        { '22P02': 'not_found' },
      );
      return rows.map(readTranscript);
    },

    async transcriptLines(transcriptId) {
      // The API gives at most 1 000 rows at a time: an hour of course holds about as many.
      const lines: TranscriptSegment[] = [];
      for (;;) {
        const rows = data(
          await supabase
            .from('transcript_segments')
            .select('start_s, end_s, text')
            .eq('transcript_id', transcriptId)
            .order('start_s')
            .order('id')
            .range(lines.length, lines.length + SEGMENTS_PER_READ - 1),
          { '22P02': 'not_found' },
        );
        lines.push(...rows);
        if (rows.length < SEGMENTS_PER_READ) return lines;
      }
    },

    async startTranscript({ entryId, name, kind, durationS, sourceRef = null }) {
      return readTranscript(
        data(
          await supabase
            .from('transcripts')
            .insert({
              entry_id: entryId,
              name: name.trim().slice(0, 255),
              source_kind: kind,
              source_ref: sourceRef,
              duration_s: durationS,
            })
            .select(TRANSCRIPT_COLUMNS)
            .single(),
          { '23503': 'not_found' },
        ),
      );
    },

    async saveTranscriptPart(transcriptId, part) {
      data(
        await supabase.rpc('save_transcript_part', {
          p_transcript_id: transcriptId,
          p_from_s: part.fromS,
          p_segments: toJson(part.segments),
          p_done_s: part.doneS,
          p_last: part.last,
          ...(part.language ? { p_language: part.language } : {}),
        }),
        { P0002: 'not_found', '22P02': 'not_found' },
      );
    },

    async deleteTranscript(transcriptId) {
      found(
        data(await supabase.from('transcripts').delete().eq('id', transcriptId).select('id'), {
          '22P02': 'not_found',
        }),
      );
    },

    async fileUrl(file, { download = false } = {}) {
      const urls = await files.urls([
        { id: file.id, ...(download ? { download: file.name } : {}) },
      ]);
      const url = urls[file.id];
      if (!url) throw new RepoError('not_found');
      return url;
    },

    async fileUrls(fileIds) {
      return fileIds.length === 0 ? {} : files.urls(fileIds.map((id) => ({ id })));
    },

    async entryPictures(entryIds) {
      if (entryIds.length === 0) return {};
      const rows = data(
        await supabase
          .from('files')
          .select('entry_id, id')
          .in('entry_id', entryIds)
          .eq('kind', 'image')
          .eq('extract_status', 'skipped')
          .order('created_at')
          .order('id'),
      );
      const firstFile = new Map<string, string>();
      for (const row of rows) {
        if (row.entry_id && !firstFile.has(row.entry_id)) firstFile.set(row.entry_id, row.id);
      }
      if (firstFile.size === 0) return {};
      const urls = await files.urls([...firstFile.values()].map((id) => ({ id })));
      const pictures: Record<string, string> = {};
      for (const [entryId, fileId] of firstFile) {
        const url = urls[fileId];
        if (url) pictures[entryId] = url;
      }
      return pictures;
    },

    cleanUpFiles,

    async moveFiles() {
      let moved = 0;
      for (let round = 0; round < MOVE_ROUNDS; round += 1) {
        const result = await files.move();
        moved += result.moved;
        // A round that moved nothing would move nothing more: files the storage cannot read.
        if (!result.left || result.moved === 0) break;
      }
      return moved;
    },

    async listSkills() {
      const rows = data(await supabase.rpc('list_skills'));
      return rows.map(({ fields, ...row }) => {
        const values = readFields(fields);
        return {
          ...row,
          level: readSkillLevel(values),
          level_set_at: readSetAt(values),
        };
      });
    },

    async createSkill({ spaceId, title }) {
      const skillType: { id: string } = data(
        await supabase.from('entry_types').select('id').eq('system_kind', 'skill').single(),
      );
      return data(
        await supabase.rpc('create_entry', {
          p_type_id: skillType.id,
          p_space_ids: [spaceId],
          p_title: title.trim(),
          p_fields: { level: 0 },
        }),
      );
    },

    async listSkillItems(skillId) {
      const rows = data(
        await supabase
          .from('skill_items')
          .select(SKILL_ITEM_COLUMNS)
          .eq('skill_id', skillId)
          .order('position')
          .order('created_at'),
        { '22P02': 'not_found' },
      ) as unknown as SkillItemRow[];
      return rows.map(readSkillItem);
    },

    async listOpenSkillItems() {
      const rows = data(
        await supabase
          .from('skill_items')
          .select(SKILL_ITEM_COLUMNS)
          .eq('done', false)
          .order('skill_id')
          .order('position')
          .order('created_at'),
      ) as unknown as SkillItemRow[];
      return rows.map(readSkillItem);
    },

    async addSkillItem(skillId, label) {
      const last = data(
        await supabase
          .from('skill_items')
          .select('position')
          .eq('skill_id', skillId)
          .order('position', { ascending: false })
          .limit(1),
      );
      const row = data<SkillItemRow>(
        await supabase
          .from('skill_items')
          .insert({
            skill_id: skillId,
            label: label.trim(),
            position: (last[0]?.position ?? 0) + 1,
          })
          .select(SKILL_ITEM_COLUMNS)
          .single(),
      );
      return readSkillItem(row);
    },

    async updateSkillItem(id, patch) {
      const update: TablesUpdate<'skill_items'> = {};
      if (patch.label !== undefined) update.label = patch.label.trim();
      if (patch.done !== undefined) update.done = patch.done;
      const row = data<SkillItemRow>(
        await supabase
          .from('skill_items')
          .update(update)
          .eq('id', id)
          .select(SKILL_ITEM_COLUMNS)
          .single(),
      );
      return readSkillItem(row);
    },

    async deleteSkillItem(id) {
      found(data(await supabase.from('skill_items').delete().eq('id', id).select('id')));
    },

    async reorderSkillItems(skillId, ids) {
      ok(await supabase.rpc('reorder_skill_items', { p_skill_id: skillId, p_ids: ids }));
    },

    async setSkillLevel(skillId, level, day) {
      ok(
        await supabase.rpc('set_skill_level', {
          p_skill_id: skillId,
          p_level: level,
          p_day: day,
        }),
      );
    },

    async listSkillLinks() {
      return data(await supabase.rpc('skill_links'));
    },

    async listSkillEvidence(skillId) {
      const rows = data(await supabase.rpc('skill_evidence', { p_skill_id: skillId }), {
        '22P02': 'not_found',
      });
      // A function's columns may be null whatever their type says.
      return rows.map((row) => ({
        ...row,
        system_kind: (row.system_kind as string | null) ?? null,
        note: (row.note as string | null) ?? null,
        excerpt: (row.excerpt as string | null) ?? '',
      }));
    },

    async listGoals() {
      const rows = data(await supabase.rpc('list_goals'));
      return rows.map(({ id, title, fields, space_ids, created_at }) => ({
        id,
        title,
        space_ids,
        created_at,
        ...readGoal(readFields(fields)),
      }));
    },

    async createGoal({ spaceId, title }) {
      const goalType: { id: string } = data(
        await supabase.from('entry_types').select('id').eq('system_kind', 'goal').single(),
      );
      return data(
        await supabase.rpc('create_entry', {
          p_type_id: goalType.id,
          p_space_ids: [spaceId],
          p_title: title.trim(),
          p_fields: { status: 'open' },
        }),
      );
    },

    async importPlaylist(spaceId, playlist) {
      return playlistImportSchema.parse(
        data(
          await supabase.rpc('import_playlist', {
            p_space_id: spaceId,
            p_playlist: toJson({
              ...playlist,
              // The description becomes the lesson's notes.
              videos: playlist.videos.map(({ description = '', ...video }) => {
                if (description.trim() === '') return video;
                const content = textToDoc(description);
                return { ...video, content, content_text: docToText(content) };
              }),
            }),
          }),
        ),
      );
    },

    async importVideo(spaceId, { description = '', ...video }) {
      const content = description.trim() === '' ? null : textToDoc(description);
      return videoImportSchema.parse(
        data(
          await supabase.rpc('import_video', {
            p_space_id: spaceId,
            p_video: toJson(
              content ? { ...video, content, content_text: docToText(content) } : video,
            ),
          }),
        ),
      );
    },

    async applySourcePath(spaceId, sourceId, skills) {
      return sourcePathAppliedSchema.parse(
        data(
          await supabase.rpc('apply_source_path', {
            p_space_id: spaceId,
            p_source_id: sourceId,
            p_skills: toJson(
              skills.map((skill) => ({
                ...skill,
                items: skill.items.map(({ label, existing_item_id, resources }) => ({
                  label,
                  existing_item_id,
                  resources: resources.map(
                    ({ entry_id, file_id, page, transcript_id, start_s }) => ({
                      entry_id,
                      file_id,
                      page,
                      transcript_id,
                      start_s,
                    }),
                  ),
                })),
              })),
            ),
          }),
        ),
      );
    },

    async listNextLessons() {
      const rows = data(await supabase.rpc('next_lessons'));
      return rows.map((row) => ({
        playlist_id: row.playlist_id,
        playlist_title: row.playlist_title,
        space_ids: row.space_ids,
        lesson_id: row.lesson_id,
        lesson_title: row.lesson_title,
        lesson_fields: readFields(row.lesson_fields),
        remaining: row.remaining,
      }));
    },

    async startTraining({
      spaceId,
      title,
      format,
      generator,
      knowledge,
      difficulty,
      targetIds,
      items,
    }) {
      return data(
        await supabase.rpc('start_training', {
          p_space_id: spaceId,
          p_title: title,
          p_fields: { format, generator, knowledge, ...(difficulty && { difficulty }) },
          p_target_ids: targetIds,
          p_items: items as unknown as Json,
        }),
      );
    },

    async getTraining(id) {
      const [entry, items, targets] = await Promise.all([
        supabase
          .from('entries')
          .select(
            'id, title, fields, deleted_at, created_at, entry_spaces(space_id), entry_types!inner(system_kind)',
          )
          .eq('id', id)
          .eq('entry_types.system_kind', 'training')
          .maybeSingle(),
        supabase
          .from('training_items')
          .select(
            'id, position, kind, prompt, expected, targets, citations, answer, answer_file_id, result, feedback, answered_at',
          )
          .eq('training_id', id)
          .order('position'),
        supabase.from('relations').select('to_id').eq('from_id', id).eq('kind', 'mentions'),
      ]);
      // A malformed id in the address reads as a missing training.
      if (entry.error?.code === '22P02') return null;
      ok(entry);
      if (!entry.data) return null;
      const { entry_spaces, fields, ...rest } = entry.data;
      return readTraining(
        { ...rest, fields: readFields(fields) },
        entry_spaces.map((link) => link.space_id),
        data(targets).map((relation) => relation.to_id),
        data(items),
      );
    },

    async answerTrainingItem(id, answer, result, fileId = null) {
      found(
        data(
          await supabase
            .from('training_items')
            .update({ answer: { ...answer }, result, answer_file_id: fileId })
            .eq('id', id)
            .select('id'),
        ),
      );
    },

    async correctTraining(id, corrections) {
      return data(
        await supabase.rpc('correct_training', {
          p_training_id: id,
          p_corrections: toJson(corrections),
        }),
      );
    },

    async finishTraining(id, { date, durationMin }) {
      return data(
        await supabase.rpc('finish_training', {
          p_training_id: id,
          p_date: date,
          // The generated types know no null for an argument: the function takes it.
          p_duration_min: durationMin as number,
        }),
      );
    },

    async reviewTraining(id, { skillIds, itemIds }) {
      ok(
        await supabase.rpc('review_training', {
          p_training_id: id,
          p_skill_ids: skillIds,
          p_item_ids: itemIds,
        }),
      );
    },

    async listLinkPreviews(kind, refs) {
      if (refs.length === 0) return [];
      const rows = data(
        await supabase
          .from('link_previews')
          .select('kind, ref, data, fetched_at')
          .eq('kind', kind)
          .in('ref', refs),
      );
      return rows.flatMap((row) => {
        const preview = readLinkPreview(row);
        return preview ? [preview] : [];
      });
    },

    async saveLinkPreview({ kind, ref, data: details }) {
      const [row] = data(
        await supabase
          .from('link_previews')
          .upsert(
            { kind, ref, data: toJson(details), fetched_at: new Date().toISOString() },
            { onConflict: 'owner_id,kind,ref' },
          )
          .select('kind, ref, data, fetched_at'),
      );
      const preview = row ? readLinkPreview(row) : null;
      if (!preview) throw new RepoError('invalid', 'bad link details');
      return preview;
    },

    async getGithubAccount() {
      const { data: row, error } = await supabase
        .from('github_accounts')
        .select('login, expires_at, updated_at')
        .maybeSingle();
      if (error) throw toRepoError(error);
      return row;
    },

    async removeGithubAccount() {
      // Row level security keeps the delete to the account's own row; the API wants a filter.
      ok(await supabase.from('github_accounts').delete().not('owner_id', 'is', null));
    },
  };
}
