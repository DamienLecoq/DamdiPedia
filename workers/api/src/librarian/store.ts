import {
  daysDataSchema,
  entryAiResponseSchema,
  githubPreviewSchema,
  githubRepoRef,
  parseFieldDefs,
  profileFromSkills,
  readGoal,
  readSkillLevel,
  trainingCitationSchema,
  TRAINING_PHOTO_BYTES,
  TRAINING_PHOTO_TYPES,
  type AiImage,
  type EntryAiResponse,
  type ApiConfig,
  type Database,
  type DaysData,
  type FieldDef,
  type GoalFields,
  type Json,
  type MeaningHit,
  type ProposalInput,
  type SessionInput,
  type TrainingCitation,
} from '@damdipedia/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { TIME_ZONE } from '../base/describe';

/**
 * What the Librarian reads and writes, as the signed-in user: every query goes through PostgREST
 * with the user's token, so RLS keeps each account to its own data, exactly as in the app.
 */

export interface StoredCapture {
  id: string;
  raw_text: string;
  status: string;
}

/** The files joined to a capture (step 12), as the Librarian takes them. */
export interface CaptureAttachments {
  /** The photos it reads, in the order they were joined. */
  photos: AiImage[];
  /** The names of the other files: it does not read them. */
  others: string[];
}

export interface ContextSpace {
  id: string;
  name: string;
  description: string | null;
  /** The link to its Gemini Notebook (spec 8.9), when the store reads it. */
  notebook_url?: string | null;
}

export interface ContextType {
  id: string;
  name: string;
  fields: FieldDef[];
  space_ids: string[];
  /** Given by listTypes: its template (spec 10.4), as stored; null for none. */
  template?: unknown;
  /** Given by allTypes only: 'session', 'skill'… for the types of the system. */
  system_kind?: string | null;
}

/**
 * A session type (plan, line 54): the default one, without an app, or the one of an app whose texts
 * the Librarian recognizes (« Séance Hevy »), with the table of its detail in its template.
 */
export interface SessionType {
  id: string;
  name: string;
  app: string | null;
  fields: FieldDef[];
  /** As stored: a document, or null. */
  template: unknown;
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
/** What the search finds (search_all): an entry, or a page of one of its files. */
export interface SearchHit {
  entry_id: string;
  type_id: string;
  title: string;
  fields: Record<string, unknown>;
  space_ids: string[];
  /** Around the words found, between U+E000 and U+E001; or the beginning of the text. */
  excerpt: string;
  file_id: string | null;
  file_name: string | null;
  /** 'pdf', 'pptx', 'txt'… for a page of a file: a page of a PPTX is a slide. */
  file_kind?: string | null;
  page: number | null;
  /** For a moment of a transcript: the transcript, and when it starts in seconds (file_name: the recording). */
  transcript_id?: string | null;
  start_s?: number | null;
}

/** An entry whose meaning print is missing or out of date (step 11): the text to read again. */
export interface EntryToEmbed {
  entry_id: string;
  title: string;
  body: string;
  /** Kept with the print: another text asks for a new one. */
  text_hash: string;
}

/** A meaning print made for an entry. */
export interface EntryPrint {
  entry_id: string;
  text_hash: string;
  vector: number[];
}

/** An entry found by the search, not a page of its files nor a moment of its transcripts. */
export function isEntryHit(hit: SearchHit): boolean {
  return hit.file_id === null && !hit.transcript_id;
}

/** A session, as the Memory lists them. */
export interface SessionRow {
  id: string;
  title: string;
  fields: Record<string, unknown>;
  content_text: string;
  space_ids: string[];
  created_at: string;
}

/** The skills of a space with all their things to know, and the links between them. */
export interface SkillTree {
  skills: Array<{
    id: string;
    title: string;
    level: number;
    space_ids: string[];
    items: Array<{ id: string; label: string; done: boolean }>;
  }>;
  links: Array<{ from_id: string; to_id: string; kind: string }>;
}

/** A goal (spec 6.9): for a year, for a day or for neither, in its spaces or in none. */
export interface StoredGoal extends GoalFields {
  id: string;
  title: string;
  space_ids: string[];
}

/** A lesson of an imported playlist: part of its Source (step 4 lot 3). */
export interface SourceLesson {
  id: string;
  title: string;
  /** Its place in the playlist (field « ordre »). */
  order: number | null;
  /** Its notes: the description of its video. */
  text: string;
}

/** A page (or slide) read from a file of an entry. */
/** A transcript of a recording of an entry (step 4 lot 4). */
export interface TranscriptWithSegments {
  transcript: StoredTranscript;
  segments: StoredSegment[];
}

export interface StoredTranscript {
  id: string;
  entry_id: string;
  name: string;
  duration_s: number;
  /** 'pending' while it is not done: it then goes as far as done_s. */
  status: string;
  done_s: number;
  language: string | null;
}

export interface StoredSegment {
  start_s: number;
  end_s: number;
  text: string;
}

export interface SourcePage {
  file_id: string;
  file_name: string;
  kind: string;
  page: number;
  text: string;
}

/**
 * A resource of a thing to know (step 4): the entry that teaches it, maybe a page of one of its
 * files, with what the entry says (its notes).
 */
export interface StoredItemResource {
  item_id: string;
  entry_id: string;
  entry_title: string;
  entry_text: string;
  file_id: string | null;
  file_name: string | null;
  page: number | null;
}

/** A page of a file, by its file and its number. */
export interface StoredPage {
  file_id: string;
  page: number;
  text: string;
}

/** An exercise done before on the same target (spec 8.10: « les derniers résultats »). */
export interface PastExercise {
  kind: string;
  prompt: string;
  result: string;
}

/** A training, as the connector lists it (spec 9, list_trainings). */
export interface StoredTraining {
  id: string;
  title: string;
  fields: Record<string, unknown>;
  created_at: string;
  space_ids: string[];
  /** What it aims at: skills, entries. */
  targets: Array<{ id: string; title: string }>;
}

/** An exercise of a training, as the correction reads it (step 5 lot 3). */
export interface StoredTrainingItem {
  id: string;
  position: number;
  kind: string;
  prompt: Record<string, unknown>;
  expected: Record<string, unknown>;
  rubric: string | null;
  citations: TrainingCitation[];
  /** Null until answered. */
  answer: Record<string, unknown> | null;
  result: string | null;
}

/** A training to correct: finished or not, with its exercises in order. */
export interface TrainingToCorrect {
  id: string;
  title: string;
  done: boolean;
  items: StoredTrainingItem[];
}

/** A picture joined to a training: the photo of answers written on paper. */
export interface TrainingPhoto {
  id: string;
  name: string;
  mime: string;
  data: ArrayBuffer;
}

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

/** A repo of a « Repo GitHub » field, as the app kept it (step 4 lot 3). */
export interface StoredRepo {
  /** "owner/name", as the field holds it. */
  ref: string;
  full_name: string;
  description: string | null;
  languages: string[];
  topics: string[];
  pushed_at: string | null;
  /** Read with the user's GitHub token (step 10). */
  private: boolean;
  readme: string | null;
  tree: string[];
  tree_truncated: boolean;
  /** The entries whose field holds a link to it, the most recently changed first. */
  entries: { id: string; title: string }[];
}

/** The user's GitHub account (step 10): its token, encrypted by the Worker. */
export interface StoredGithubAccount {
  login: string;
  token_cipher: string;
  expires_at: string | null;
}

/** 'action': the changes an action of the user proposes (step 7, lot 2). */
export type EntryProposalsKind = 'enrich' | 'rewrite' | 'action';

export interface LibrarianStore {
  getCapture(id: string): Promise<StoredCapture | null>;
  /**
   * The files joined to a capture (step 12), first joined first: the first photos the AI reads
   * (JPEG, PNG or WebP, 5 MB at most each), up to `photoLimit`, and the names of the others.
   */
  captureAttachments(captureId: string, photoLimit: number): Promise<CaptureAttachments>;
  /** Spaces in use, archived ones left out. */
  listSpaces(): Promise<ContextSpace[]>;
  /** The user's own types (not the system ones), with the spaces they are used in. */
  listTypes(): Promise<ContextType[]>;
  /** Every type, the system ones (Séance, Compétence…) included: what the Memory may filter on. */
  allTypes(): Promise<ContextType[]>;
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
  /** The search of the « Chercher » palette: entries and pages of files, the best first. */
  searchAll(
    query: string,
    options: { spaceId: string | null; typeId: string | null; limit: number },
  ): Promise<SearchHit[]>;
  /** The entries whose meaning print by `model` is missing or out of date, latest changed first. */
  entriesToEmbed(model: string, limit: number): Promise<EntryToEmbed[]>;
  /** Keeps meaning prints by `model`, in place of those before. */
  saveEmbeddings(model: string, prints: EntryPrint[]): Promise<void>;
  /** The entries closest in meaning to a print by `model`, closest first. */
  searchMeaning(
    vector: number[],
    model: string,
    options: { spaceId: string | null; typeId: string | null; limit: number },
  ): Promise<MeaningHit[]>;
  /** Sessions outside the trash, the latest first; dates as YYYY-MM-DD, both included. */
  listSessions(options: {
    spaceId: string | null;
    from: string | null;
    to: string | null;
    limit: number;
  }): Promise<SessionRow[]>;
  /**
   * What each day of a period held (step 14), both days included, about a year at most; the start
   * of the sessions' texts on demand.
   */
  readDays(from: string, to: string, options: { texts: boolean }): Promise<DaysData>;
  /** The skills of a space (every space when null), their links with each other and the goals. */
  skillTree(spaceId: string | null): Promise<SkillTree>;
  /** The goals of a space (when null, all of them, in a space or not), the first written first. */
  listGoals(spaceId: string | null): Promise<StoredGoal[]>;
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
  /** The session types: the default one and those of the apps. */
  sessionTypes(): Promise<SessionType[]>;
  /** The apps whose session type the user refused: it is not proposed again. */
  refusedApps(): Promise<string[]>;
  getEntry(id: string): Promise<StoredEntry | null>;
  entryLinks(id: string): Promise<StoredLink[]>;
  /** Stores what the AI proposes about an entry; the settings may apply some at once. */
  storeEntryProposals(
    entryId: string,
    kind: EntryProposalsKind,
    proposals: ProposalInput[],
  ): Promise<EntryAiResponse>;
  /** A thing to know by its id, with its skill. */
  getSkillItem(id: string): Promise<(StoredSkillItem & { skill_id: string }) | null>;
  /** Claude tells a session (spec 9, log_session): a capture from 'mcp', filed at once. */
  logSession(input: {
    rawText: string;
    session: SessionInput;
  }): Promise<{ sessionId: string; captureId: string }>;
  /** What Claude proposes, waiting for the user's agreement; with a session, on its capture. */
  storeMcpProposals(proposals: ProposalInput[], sessionId: string | null): Promise<string[]>;
  /** Applies Claude's proposals the user agreed to; returns what each became. */
  applyMcpProposals(ids: string[]): Promise<AppliedProposal[]>;
  /** The repos the app read details of (found repos only). */
  listRepos(): Promise<StoredRepo[]>;
  /** The user's GitHub account and token (step 10), if given. */
  getGithubAccount(): Promise<StoredGithubAccount | null>;
  /** Keeps the user's GitHub account, in place of the one before. */
  saveGithubAccount(account: StoredGithubAccount): Promise<void>;
  /** The lessons of a playlist's Source, outside the trash, in their order. */
  sourceLessons(sourceId: string): Promise<SourceLesson[]>;
  /** The pages read from the files of an entry, file by file, page by page; `limit` at most. */
  entryPages(entryId: string, limit: number): Promise<SourcePage[]>;
  /** The transcripts of an entry, oldest first. */
  entryTranscripts(entryId: string): Promise<StoredTranscript[]>;
  getTranscript(id: string): Promise<StoredTranscript | null>;
  /** The segments of a transcript, in their order; `limit` at most. */
  transcriptSegments(transcriptId: string, limit: number): Promise<StoredSegment[]>;
  /**
   * The transcripts of several entries (the lessons of a playlist) with their segments, in a few
   * calls: `limit` segments at most in all, transcript after transcript.
   */
  entriesTranscripts(entryIds: string[], limit: number): Promise<TranscriptWithSegments[]>;
  /** The resources of these things to know, outside the trash, in their order. */
  itemResources(itemIds: string[]): Promise<StoredItemResource[]>;
  /** The things to know an entry teaches: those that have it as a resource. */
  entryItems(entryId: string): Promise<Array<StoredSkillItem & { skill_id: string }>>;
  /** These pages of files, those that were read. */
  filePages(refs: ReadonlyArray<{ file_id: string; page: number }>): Promise<StoredPage[]>;
  /** The exercises answered in the latest trainings aiming at these targets, the latest first. */
  pastExercises(targetIds: string[], limit: number): Promise<PastExercise[]>;
  /** Trainings outside the trash, the latest first; of a space, or aiming at a target. */
  listTrainings(options: {
    spaceId: string | null;
    targetId: string | null;
    limit: number;
  }): Promise<StoredTraining[]>;
  /**
   * The pages read of a file of an entry, from one page to another (both included), `limit` at
   * most; null when the entry has no such file read.
   */
  entryFilePages(
    entryId: string,
    fileId: string,
    range: { from: number | null; to: number | null; limit: number },
  ): Promise<{ name: string; pages: StoredPage[] } | null>;
  /** A training outside the trash with its exercises; null when there is none of that id. */
  trainingToCorrect(id: string): Promise<TrainingToCorrect | null>;
  /**
   * A picture among the files of a training, with its content; null when it is not one, or too
   * big to send.
   */
  trainingPhoto(trainingId: string, fileId: string): Promise<TrainingPhoto | null>;
}

export interface AppliedProposal {
  id: string;
  op: string;
  status: 'applied' | 'rejected';
  result: Record<string, unknown> | null;
}

export type StoreErrorCode =
  | 'not_found'
  | 'capture_filed'
  | 'capture_changed'
  | 'needs_a_space'
  | 'proposal_decided'
  | 'invalid'
  | 'unknown';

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
  'proposal_decided',
]);

function toStoreError(error: DbError): StoreError {
  if (error.code === '23514' && error.hint && RULE_HINTS.has(error.hint)) {
    return new StoreError(error.hint as StoreErrorCode, error.message);
  }
  if (error.code === 'P0002' || error.code === '22P02') {
    return new StoreError('not_found', error.message);
  }
  if (error.code === '22023') return new StoreError('invalid', error.message);
  return new StoreError('unknown', error.message);
}

const TRANSCRIPT_COLUMNS = 'id, entry_id, name, duration_s, status, done_s, language';
/** Rows read at once from the API, its limit. */
const SEGMENT_PAGE = 1000;
/** Ids given to one call with `in`. */
const ID_BATCH = 100;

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

/** `files`: the stored files (R2); a file not moved there yet is read from Supabase Storage. */
export function createSupabaseStore(
  config: ApiConfig,
  accessToken: string,
  files?: R2Bucket,
): LibrarianStore {
  const supabase: SupabaseClient<Database> = createClient<Database>(
    config.SUPABASE_URL,
    config.SUPABASE_PUBLISHABLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    },
  );

  async function entrySpaces(entryIds: string[]): Promise<Map<string, string[]>> {
    const spaces = new Map<string, string[]>();
    if (entryIds.length === 0) return spaces;
    const rows = data(
      await supabase.from('entry_spaces').select('entry_id, space_id').in('entry_id', entryIds),
    );
    for (const row of rows) {
      spaces.set(row.entry_id, [...(spaces.get(row.entry_id) ?? []), row.space_id]);
    }
    return spaces;
  }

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

    async captureAttachments(captureId, photoLimit) {
      const rows = data(
        await supabase
          .from('files')
          .select('name, mime, kind, size_bytes, path, extract_status')
          .eq('capture_id', captureId)
          .order('created_at')
          .order('id'),
      );
      const photos: AiImage[] = [];
      const others: string[] = [];
      for (const row of rows) {
        // Its content has not arrived: the file is not there yet.
        if (row.extract_status === 'uploading') continue;
        const mime = row.mime ?? '';
        const readable =
          row.kind === 'image' &&
          (TRAINING_PHOTO_TYPES as readonly string[]).includes(mime) &&
          (row.size_bytes ?? 0) <= TRAINING_PHOTO_BYTES &&
          photos.length < photoLimit;
        const stored = readable && files ? await files.get(row.path) : null;
        if (stored && stored.size <= TRAINING_PHOTO_BYTES) {
          photos.push({ mimeType: mime, data: await stored.arrayBuffer() });
        } else {
          others.push(row.name);
        }
      }
      return { photos, others };
    },

    async listSpaces() {
      return data(
        await supabase
          .from('spaces')
          .select('id, name, description, notebook_url')
          .is('archived_at', null)
          .order('position')
          .order('created_at'),
      );
    },

    async listTypes() {
      const types = data(
        await supabase
          .from('entry_types')
          .select('id, name, fields, template, type_spaces(space_id)')
          .is('system_kind', null)
          .order('created_at'),
      );
      return types.map((type) => ({
        id: type.id,
        name: type.name,
        fields: parseFieldDefs(type.fields),
        space_ids: type.type_spaces.map((link) => link.space_id),
        template: type.template,
      }));
    },

    async allTypes() {
      const types = data(
        await supabase
          .from('entry_types')
          .select('id, name, fields, system_kind, type_spaces(space_id)')
          .order('created_at'),
      );
      return types.map((type) => ({
        id: type.id,
        name: type.name,
        fields: parseFieldDefs(type.fields),
        space_ids: type.type_spaces.map((link) => link.space_id),
        system_kind: type.system_kind,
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

    entrySpaces,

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

    async searchAll(query, { spaceId, typeId, limit }) {
      const rows = data(
        await supabase.rpc('search_all', {
          p_query: query,
          p_limit: limit,
          ...(spaceId ? { p_space_id: spaceId } : {}),
          ...(typeId ? { p_type_id: typeId } : {}),
        }),
      );
      return rows.map((row) => ({
        entry_id: row.entry_id,
        type_id: row.type_id,
        title: row.title,
        fields: readFields(row.fields),
        space_ids: row.space_ids,
        excerpt: row.excerpt,
        file_id: row.file_id,
        file_name: row.file_name,
        file_kind: row.file_kind,
        page: row.page,
        transcript_id: row.transcript_id,
        start_s: row.start_s,
      }));
    },

    async entriesToEmbed(model, limit) {
      return data(await supabase.rpc('entries_to_embed', { p_model: model, p_limit: limit }));
    },

    async saveEmbeddings(model, prints) {
      if (prints.length === 0) return;
      const { error } = await supabase.from('entry_embeddings').upsert(
        prints.map((print) => ({
          entry_id: print.entry_id,
          model,
          text_hash: print.text_hash,
          embedding: JSON.stringify(print.vector),
        })),
        { onConflict: 'entry_id' },
      );
      if (error) throw toStoreError(error);
    },

    async searchMeaning(vector, model, { spaceId, typeId, limit }) {
      const rows = data(
        await supabase.rpc('search_meaning', {
          p_embedding: JSON.stringify(vector),
          p_model: model,
          p_limit: limit,
          ...(spaceId ? { p_space_id: spaceId } : {}),
          ...(typeId ? { p_type_id: typeId } : {}),
        }),
      );
      return rows.map((row) => ({
        entry_id: row.entry_id,
        type_id: row.type_id,
        title: row.title,
        fields: readFields(row.fields),
        space_ids: row.space_ids,
        excerpt: row.excerpt,
        similarity: row.similarity,
      }));
    },

    async listSessions({ spaceId, from, to, limit }) {
      let query = supabase
        .from('entries')
        .select(
          'id, title, fields, content_text, created_at, entry_spaces!inner(space_id), entry_types!inner(system_kind)',
        )
        .eq('entry_types.system_kind', 'session')
        .is('deleted_at', null);
      if (spaceId) query = query.eq('entry_spaces.space_id', spaceId);
      if (from) query = query.gte('fields->>date', from);
      if (to) query = query.lte('fields->>date', to);
      const rows = data(
        await query
          .order('fields->>date', { ascending: false })
          .order('created_at', {
            ascending: false,
          })
          .limit(limit),
      );
      // Filtered on one space, the join keeps only it: the spaces are read again.
      const spaces = await entrySpaces(rows.map((row) => row.id));
      return rows.map((row) => ({
        id: row.id,
        title: row.title,
        fields: readFields(row.fields),
        content_text: row.content_text,
        space_ids: spaces.get(row.id) ?? [],
        created_at: row.created_at,
      }));
    },

    async readDays(from, to, { texts }) {
      return daysDataSchema.parse(
        data(
          await supabase.rpc('read_days', {
            p_from: from,
            p_to: to,
            p_time_zone: TIME_ZONE,
            p_texts: texts,
          }),
        ),
      );
    },

    async skillTree(spaceId) {
      const [skills, links] = await Promise.all([
        supabase.rpc('list_skills'),
        supabase.rpc('skill_links'),
      ]);
      const kept = data(skills).filter((skill) => !spaceId || skill.space_ids.includes(spaceId));
      const ids = new Set(kept.map((skill) => skill.id));
      const items =
        kept.length === 0
          ? []
          : data(
              await supabase
                .from('skill_items')
                .select('id, skill_id, label, done')
                .in('skill_id', [...ids])
                .order('position')
                .order('created_at'),
            );
      return {
        skills: kept.map((skill) => ({
          id: skill.id,
          title: skill.title,
          level: readSkillLevel(readFields(skill.fields)),
          space_ids: skill.space_ids,
          items: items
            .filter((item) => item.skill_id === skill.id)
            .map((item) => ({ id: item.id, label: item.label, done: item.done })),
        })),
        links: data(links)
          .filter((link) => ids.has(link.from_id) || ids.has(link.to_id))
          .map((link) => ({ from_id: link.from_id, to_id: link.to_id, kind: link.kind })),
      };
    },

    async listGoals(spaceId) {
      return data(await supabase.rpc('list_goals'))
        .filter((goal) => !spaceId || goal.space_ids.includes(spaceId))
        .map(({ id, title, space_ids, fields }) => ({
          id,
          title,
          space_ids,
          ...readGoal(readFields(fields)),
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

    async sourceLessons(sourceId) {
      const parts = data(
        await supabase
          .from('relations')
          .select('from_id')
          .eq('to_id', sourceId)
          .eq('kind', 'part_of'),
      );
      if (parts.length === 0) return [];
      const rows = data(
        await supabase
          .from('entries')
          .select('id, title, fields, content_text, created_at')
          .in(
            'id',
            parts.map((part) => part.from_id),
          )
          .is('deleted_at', null),
      );
      const order = (fields: Record<string, unknown>) =>
        typeof fields.ordre === 'number' ? fields.ordre : null;
      return rows
        .map((row) => ({ row, fields: readFields(row.fields) }))
        .sort(
          (a, b) =>
            (order(a.fields) ?? Number.POSITIVE_INFINITY) -
              (order(b.fields) ?? Number.POSITIVE_INFINITY) ||
            a.row.created_at.localeCompare(b.row.created_at),
        )
        .map(({ row, fields }) => ({
          id: row.id,
          title: row.title,
          order: order(fields),
          text: row.content_text,
        }));
    },

    async entryPages(entryId, limit) {
      const files = data(
        await supabase
          .from('files')
          .select('id, name, kind, created_at')
          .eq('entry_id', entryId)
          .eq('extract_status', 'done')
          .order('created_at'),
      );
      if (files.length === 0) return [];
      const pages = data(
        await supabase
          .from('file_pages')
          .select('file_id, page, text')
          .in(
            'file_id',
            files.map((file) => file.id),
          )
          .order('page')
          .limit(limit),
      );
      return files.flatMap((file) =>
        pages
          .filter((page) => page.file_id === file.id && page.text.trim() !== '')
          .map((page) => ({
            file_id: file.id,
            file_name: file.name,
            kind: file.kind,
            page: page.page,
            text: page.text,
          })),
      );
    },

    async entryTranscripts(entryId) {
      return data(
        await supabase
          .from('transcripts')
          .select(TRANSCRIPT_COLUMNS)
          .eq('entry_id', entryId)
          .order('created_at'),
      );
    },

    async getTranscript(id) {
      const rows = data(await supabase.from('transcripts').select(TRANSCRIPT_COLUMNS).eq('id', id));
      return rows[0] ?? null;
    },

    async transcriptSegments(transcriptId, limit) {
      // The API gives at most 1 000 rows at a time: an hour of course holds about as many.
      const segments: StoredSegment[] = [];
      while (segments.length < limit) {
        const from = segments.length;
        const rows = data(
          await supabase
            .from('transcript_segments')
            .select('start_s, end_s, text')
            .eq('transcript_id', transcriptId)
            .order('start_s')
            .order('id')
            .range(from, Math.min(from + SEGMENT_PAGE, limit) - 1),
        );
        segments.push(...rows);
        if (rows.length < Math.min(SEGMENT_PAGE, limit - from)) break;
      }
      return segments;
    },

    async entriesTranscripts(entryIds, limit) {
      // Ids in batches: the address of a call stays short.
      const transcripts: StoredTranscript[] = [];
      for (let index = 0; index < entryIds.length; index += ID_BATCH) {
        transcripts.push(
          ...data(
            await supabase
              .from('transcripts')
              .select(TRANSCRIPT_COLUMNS)
              .in('entry_id', entryIds.slice(index, index + ID_BATCH))
              .gt('done_s', 0)
              .order('created_at'),
          ),
        );
      }
      const segments = new Map<string, StoredSegment[]>();
      let read = 0;
      for (let index = 0; index < transcripts.length && read < limit; index += ID_BATCH) {
        const ids = transcripts.slice(index, index + ID_BATCH).map((transcript) => transcript.id);
        for (let from = 0; read < limit;) {
          const rows = data(
            await supabase
              .from('transcript_segments')
              .select('transcript_id, start_s, end_s, text')
              .in('transcript_id', ids)
              .order('transcript_id')
              .order('start_s')
              .order('id')
              .range(from, from + Math.min(SEGMENT_PAGE, limit - read) - 1),
          );
          for (const { transcript_id, ...segment } of rows) {
            segments.set(transcript_id, [...(segments.get(transcript_id) ?? []), segment]);
          }
          read += rows.length;
          from += rows.length;
          if (rows.length < SEGMENT_PAGE) break;
        }
      }
      return transcripts.map((transcript) => ({
        transcript,
        segments: segments.get(transcript.id) ?? [],
      }));
    },

    async itemResources(itemIds) {
      if (itemIds.length === 0) return [];
      const rows: Array<{
        item_id: string;
        entry_id: string;
        file_id: string | null;
        page: number | null;
        entries: { title: string; content_text: string; deleted_at: string | null };
        files: { name: string } | null;
      }> = [];
      for (let index = 0; index < itemIds.length; index += ID_BATCH) {
        rows.push(
          ...data(
            await supabase
              .from('skill_item_resources')
              .select(
                'item_id, entry_id, file_id, page, entries!inner(title, content_text, deleted_at), files(name)',
              )
              .in('item_id', itemIds.slice(index, index + ID_BATCH))
              .is('entries.deleted_at', null)
              .order('position')
              .order('created_at'),
          ),
        );
      }
      return rows.map((row) => ({
        item_id: row.item_id,
        entry_id: row.entry_id,
        entry_title: row.entries.title,
        entry_text: row.entries.content_text,
        file_id: row.file_id,
        file_name: row.files?.name ?? null,
        page: row.page,
      }));
    },

    async entryItems(entryId) {
      const rows = data(
        await supabase
          .from('skill_item_resources')
          .select('skill_items!inner(id, label, done, skill_id, position)')
          .eq('entry_id', entryId),
      );
      const seen = new Set<string>();
      return rows
        .map((row) => row.skill_items)
        .filter((item) => !seen.has(item.id) && seen.add(item.id))
        .sort((a, b) => a.position - b.position)
        .map(({ id, label, done, skill_id }) => ({ id, label, done, skill_id }));
    },

    async filePages(refs) {
      if (refs.length === 0) return [];
      const fileIds = [...new Set(refs.map((ref) => ref.file_id))].slice(0, ID_BATCH);
      const pages = [...new Set(refs.map((ref) => ref.page))].slice(0, ID_BATCH);
      const wanted = new Set(refs.map((ref) => `${ref.file_id}:${ref.page}`));
      const rows = data(
        await supabase
          .from('file_pages')
          .select('file_id, page, text')
          .in('file_id', fileIds)
          .in('page', pages)
          .limit(SEGMENT_PAGE),
      );
      return rows.filter((row) => wanted.has(`${row.file_id}:${row.page}`));
    },

    async pastExercises(targetIds, limit) {
      if (targetIds.length === 0) return [];
      const mentions = data(
        await supabase
          .from('relations')
          .select('from_id')
          .in('to_id', targetIds.slice(0, ID_BATCH))
          .eq('kind', 'mentions')
          .order('created_at', { ascending: false })
          .limit(ID_BATCH),
      );
      if (mentions.length === 0) return [];
      const rows = data(
        await supabase
          .from('training_items')
          .select('kind, prompt, result')
          .in('training_id', [...new Set(mentions.map((mention) => mention.from_id))])
          .not('result', 'is', null)
          .order('answered_at', { ascending: false })
          .limit(limit),
      );
      return rows.flatMap((row) => {
        const text = readFields(row.prompt).text;
        return typeof text === 'string' && row.result
          ? [{ kind: row.kind, prompt: text, result: row.result }]
          : [];
      });
    },

    async listTrainings({ spaceId, targetId, limit }) {
      let ids: string[] | null = null;
      if (targetId) {
        const mentions = data(
          await supabase
            .from('relations')
            .select('from_id')
            .eq('to_id', targetId)
            .eq('kind', 'mentions')
            .order('created_at', { ascending: false })
            .limit(ID_BATCH),
        );
        ids = mentions.map((mention) => mention.from_id);
        if (ids.length === 0) return [];
      }
      let query = supabase
        .from('entries')
        .select(
          'id, title, fields, created_at, entry_spaces!inner(space_id), entry_types!inner(system_kind)',
        )
        .eq('entry_types.system_kind', 'training')
        .is('deleted_at', null);
      if (spaceId) query = query.eq('entry_spaces.space_id', spaceId);
      if (ids) query = query.in('id', ids);
      const rows = data(await query.order('created_at', { ascending: false }).limit(limit));
      if (rows.length === 0) return [];
      const trainingIds = rows.map((row) => row.id);
      const [spaces, targets] = await Promise.all([
        entrySpaces(trainingIds),
        supabase
          .from('relations')
          .select('from_id, to_id')
          .in('from_id', trainingIds)
          .eq('kind', 'mentions'),
      ]);
      const links = data(targets);
      const titles = new Map<string, string>();
      if (links.length > 0) {
        const named = data(
          await supabase
            .from('entries')
            .select('id, title')
            .in('id', [...new Set(links.map((link) => link.to_id))].slice(0, ID_BATCH))
            .is('deleted_at', null),
        );
        for (const entry of named) titles.set(entry.id, entry.title);
      }
      return rows.map((row) => ({
        id: row.id,
        title: row.title,
        fields: readFields(row.fields),
        created_at: row.created_at,
        space_ids: spaces.get(row.id) ?? [],
        targets: links.flatMap((link) => {
          const title = link.from_id === row.id ? titles.get(link.to_id) : undefined;
          return title === undefined ? [] : [{ id: link.to_id, title }];
        }),
      }));
    },

    async entryFilePages(entryId, fileId, { from, to, limit }) {
      const file = data(
        await supabase
          .from('files')
          .select('id, name')
          .eq('id', fileId)
          .eq('entry_id', entryId)
          .eq('extract_status', 'done')
          .limit(1),
      )[0];
      if (!file) return null;
      let query = supabase.from('file_pages').select('file_id, page, text').eq('file_id', file.id);
      if (from !== null) query = query.gte('page', from);
      if (to !== null) query = query.lte('page', to);
      const pages = data(await query.order('page').limit(limit));
      return { name: file.name, pages: pages.filter((page) => page.text.trim() !== '') };
    },

    async trainingToCorrect(id) {
      const [entry, items] = await Promise.all([
        supabase
          .from('entries')
          .select('id, title, fields, entry_types!inner(system_kind)')
          .eq('id', id)
          .eq('entry_types.system_kind', 'training')
          .is('deleted_at', null)
          .maybeSingle(),
        supabase
          .from('training_items')
          .select('id, position, kind, prompt, expected, rubric, citations, answer, result')
          .eq('training_id', id)
          .order('position'),
      ]);
      if (entry.error) throw toStoreError(entry.error);
      if (!entry.data) return null;
      return {
        id: entry.data.id,
        title: entry.data.title,
        done: readFields(entry.data.fields).status === 'done',
        items: data(items).map((item) => ({
          id: item.id,
          position: item.position,
          kind: item.kind,
          prompt: readFields(item.prompt),
          expected: readFields(item.expected),
          rubric: item.rubric,
          citations: Array.isArray(item.citations)
            ? item.citations.flatMap((citation) => {
                const parsed = trainingCitationSchema.safeParse(citation);
                return parsed.success ? [parsed.data] : [];
              })
            : [],
          answer: item.answer === null ? null : readFields(item.answer),
          result: item.result,
        })),
      };
    },

    async trainingPhoto(trainingId, fileId) {
      const file = data(
        await supabase
          .from('files')
          .select('id, bucket, path, name, mime, size_bytes, kind')
          .eq('id', fileId)
          .eq('entry_id', trainingId)
          .limit(1),
      )[0];
      if (!file || file.kind !== 'image' || (file.size_bytes ?? 0) > TRAINING_PHOTO_BYTES) {
        return null;
      }
      const stored = files ? await files.get(file.path) : null;
      if (stored) {
        if (stored.size > TRAINING_PHOTO_BYTES) return null;
        return {
          id: file.id,
          name: file.name,
          mime: file.mime ?? stored.httpMetadata?.contentType ?? 'image/jpeg',
          data: await stored.arrayBuffer(),
        };
      }
      const downloaded = await supabase.storage.from(file.bucket).download(file.path);
      if (downloaded.error) throw new StoreError('unknown', downloaded.error.message);
      const bytes = await downloaded.data.arrayBuffer();
      if (bytes.byteLength > TRAINING_PHOTO_BYTES) return null;
      return {
        id: file.id,
        name: file.name,
        mime: file.mime ?? downloaded.data.type,
        data: bytes,
      };
    },

    async listRepos() {
      const [previews, links] = await Promise.all([
        supabase.from('link_previews').select('ref, data').eq('kind', 'github_repo'),
        supabase.rpc('github_links'),
      ]);
      // The entries of each repo, by the ref the app keeps its preview under.
      const entries = new Map<string, { id: string; title: string }[]>();
      for (const link of data(links)) {
        const ref = githubRepoRef(link.url);
        if (!ref) continue;
        const list = entries.get(ref) ?? [];
        if (!list.some((entry) => entry.id === link.entry_id)) {
          list.push({ id: link.entry_id, title: link.title });
        }
        entries.set(ref, list);
      }
      return data(previews).flatMap((row): StoredRepo[] => {
        const parsed = githubPreviewSchema.safeParse(row.data);
        if (!parsed.success || parsed.data.status !== 'ok') return [];
        const repo = parsed.data;
        return [
          {
            ref: row.ref,
            full_name: repo.full_name,
            description: repo.description,
            languages: repo.languages,
            topics: repo.topics,
            pushed_at: repo.pushed_at,
            private: repo.private === true,
            readme: repo.readme ?? null,
            tree: repo.tree ?? [],
            tree_truncated: repo.tree_truncated ?? repo.tree === undefined,
            entries: entries.get(row.ref) ?? [],
          },
        ];
      });
    },

    async getGithubAccount() {
      const { data: row, error } = await supabase
        .from('github_accounts')
        .select('login, token_cipher, expires_at')
        .maybeSingle();
      if (error) throw toStoreError(error);
      return row;
    },

    async saveGithubAccount(account) {
      const { error } = await supabase
        .from('github_accounts')
        .upsert(account, { onConflict: 'owner_id' });
      if (error) throw toStoreError(error);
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

    async sessionTypes() {
      const types = data(
        await supabase
          .from('entry_types')
          .select('id, name, app, fields, template')
          .eq('system_kind', 'session')
          .order('created_at'),
      );
      return types.map((type) => ({
        id: type.id,
        name: type.name,
        app: type.app,
        fields: parseFieldDefs(type.fields),
        template: type.template,
      }));
    },

    async refusedApps() {
      const rows = data(
        await supabase
          .from('ai_proposals')
          .select('payload')
          .eq('op', 'create_type')
          .eq('status', 'rejected')
          .order('created_at', { ascending: false })
          .limit(50),
      );
      const apps = rows.flatMap(({ payload }) => {
        const app = readFields(payload).app;
        return typeof app === 'string' && app.trim() !== '' ? [app.trim()] : [];
      });
      return [...new Set(apps)];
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

    async getSkillItem(id) {
      const rows = data(
        await supabase
          .from('skill_items')
          .select('id, label, done, skill_id')
          .eq('id', id)
          .limit(1),
      );
      return rows[0] ?? null;
    },

    async logSession({ rawText, session }) {
      const inserted = await supabase
        .from('captures')
        .insert({ raw_text: rawText, origin: 'mcp' })
        .select('id')
        .single();
      if (inserted.error) throw toStoreError(inserted.error);
      const capture = inserted.data;
      const sessionId = data(
        await supabase.rpc('file_capture_with_ai', {
          p_capture_id: capture.id,
          p_raw_text: rawText,
          p_session: toJson(session),
          p_proposals: [],
          p_origin: 'mcp',
        }),
      );
      return { sessionId, captureId: capture.id };
    },

    async storeMcpProposals(proposals, sessionId) {
      return data(
        await supabase.rpc('store_mcp_proposals', {
          p_proposals: toJson(proposals),
          ...(sessionId ? { p_session_id: sessionId } : {}),
        }),
      );
    },

    async applyMcpProposals(ids) {
      const rows = data(await supabase.rpc('apply_mcp_proposals', { p_ids: ids }));
      return appliedSchema.parse(rows);
    },
  };
}

const appliedSchema = z.array(
  z.object({
    id: z.string(),
    op: z.string(),
    status: z.enum(['applied', 'rejected']),
    result: z.record(z.string(), z.unknown()).nullable(),
  }),
);
