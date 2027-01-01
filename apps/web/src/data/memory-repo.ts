import {
  contentWithTemplate,
  isTemplateDoc,
  aiPreferencesSchema,
  aiActionDraftSchema,
  automationDraftSchema,
  runAutomations,
  shownAutomations,
  automationValueOf,
  type Automation,
  type AutomationEvent,
  type AutomationValue,
  DAY_NOTE_MAX,
  DAY_RATINGS,
  type DayNote,
  type DaysData,
  emptyDays,
  docToText,
  FIELD_SOURCES_KEY,
  formatClock,
  formatPoints,
  trainingScore,
  TRAINING_MAX_ITEMS,
  entryTypeSchema,
  isNotebookUrl,
  mentionedIds,
  moveMoment,
  referencedIds,
  textToDoc,
  viewSchema,
  readGoal,
  readWidgets,
  type AiAction,
  type Widget,
  widgetsSchema,
  EMPTY_VIEW_CONFIG,
  validationPolicySchema,
  type AiProposal,
  type AiSettings,
  type AiUsageToday,
  type Capture,
  type NewCaptureFile,
  CAPTURE_FILES_MAX,
  type EntryAiResponse,
  type EntryType,
  type FieldDef,
  type PathSkill,
  type ProposalEdit,
  type ProposalInput,
  type SessionInput,
  type Space,
  type SystemKind,
  type TrainingCitation,
  type TrainingResult,
  type TranscriptSegment,
  type TierPlacement,
  type View,
  type ViewConfig,
  type ViewLayout,
  addedFileType,
  EXERCISE_KINDS,
  MAX_FILE_BYTES,
  emptyExportTables,
  type ExportRow,
  type ExportTable,
  type GithubAccount,
  type LinkPreview,
  LESSON_FIELDS,
  LESSON_TYPE_NAME,
  youtubePlaylistUrl,
  youtubeVideoUrl,
} from '@damdipedia/shared';
import {
  bySessionDate,
  MARK_END,
  MARK_START,
  readLevel,
  readTraining,
  RepoError,
  sessionSummary,
  VERSION_PAUSE_MS,
  type CaptureFile,
  type EntryDetail,
  type EntryFile,
  type EntryLink,
  type GithubAccountRow,
  type ImportCounts,
  type LinkKind,
  type NextLesson,
  type NextStepSettings,
  type Repo,
  type SkillItem,
  type SpaceEntry,
  type SearchResult,
  type Transcript,
  type TranscriptPart,
  type VersionActor,
  type SpaceInput,
  type TypeInput,
  type TypeSpace,
} from './repo';
import { dayDate, localDay } from '../lib/dates';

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

/** What the `api` Worker gives `store_entry_proposals` after Étoffer or a rewrite. */
export interface EntryProposalsInput {
  entryId: string;
  /** 'action': the changes an action proposes (step 7, lot 2), any field. */
  kind: 'enrich' | 'rewrite' | 'action';
  proposals: ProposalInput[];
}

/** The in-memory repo, plus what the Worker does in the app: the tests play its part. */
export interface MemoryRepo extends Repo {
  fileCaptureWithAi(input: AiFilingInput): Promise<string>;
  /** Keeps a GitHub account, as the Worker does when the user gives a token (step 10). */
  keepGithubAccount(account: GithubAccount): void;
  storeEntryProposals(input: EntryProposalsInput): Promise<EntryAiResponse>;
  /** A call to the AI, as the Worker logs it. */
  logAiUse(feature: string, use?: { ok?: boolean; input?: number; output?: number }): void;
  /** How many files have stored content: those deleted lose it at cleanUpFiles. */
  storedFileCount(): number;
  /** Moves the clock on, as if the person had paused that long. */
  passTime(ms: number): void;
}

/** A resource of a thing to know, as skill_item_resources keeps it. */
interface StoredResource {
  id: string;
  entry_id: string;
  file_id: string | null;
  page: number | null;
  transcript_id?: string | null;
  start_s?: number | null;
  position: number;
  created_at: string;
}

/** A segment of a transcript, as transcript_segments keeps it. */
type StoredSegment = TranscriptSegment & { id: string };

/** A thing to know as the table keeps it, with its resources by their ids. */
type StoredItem = Omit<SkillItem, 'resources'> & { resources?: StoredResource[] };

/** An exercise as training_items keeps it. */
interface StoredTrainingItem {
  id: string;
  training_id: string;
  position: number;
  kind: string;
  prompt: Record<string, unknown>;
  expected: Record<string, unknown>;
  rubric: string | null;
  targets: string[];
  citations: unknown[];
  answer: Record<string, unknown> | null;
  answer_file_id: string | null;
  result: TrainingResult | null;
  self_assessed: boolean;
  feedback: string | null;
  answered_at: string | null;
  created_at: string;
}

interface StoredRelation {
  id: string;
  from_id: string;
  to_id: string;
  kind: string;
  /** Evidence: what it shows, or the difficulty noted. */
  note?: string | null;
  created_at: string;
}

interface StoredVersion {
  id: string;
  entry_id: string;
  snapshot: Pick<StoredEntry, 'title' | 'fields' | 'content' | 'content_text' | 'raw_text'>;
  actor: VersionActor;
  reason: string;
  created_at: string;
}

/** A change in the state of an entry, as the base's triggers keep it (entry_changes, step 14). */
interface StoredChange {
  id: string;
  entry_id: string;
  field: string;
  value_before: AutomationValue | null;
  value_after: AutomationValue | null;
  session_id: string | null;
  created_at: string;
}

/** The fields whose changes are kept, like private.tracked_fields. */
function trackedFields(type: EntryType): string[] {
  if (type.system_kind === 'skill') return ['level'];
  if (type.system_kind === 'goal') return ['status'];
  if (type.system_kind !== null) return [];
  return type.fields
    .filter((def) => ['status', 'checkbox', 'number', 'duration'].includes(def.kind))
    .map((def) => def.key);
}

/**
 * Order of application, like private.op_rank: new entries and fields first, then changes, then
 * links (which may need both). Undoing goes the other way round.
 */
const OP_RANK: Record<string, number> = {
  create_entry: 0,
  add_field: 1,
  update_entry: 2,
  rewrite_entry: 3,
  link: 4,
};

function byRank(a: AiProposal, b: AiProposal): number {
  return (OP_RANK[a.op] ?? 9) - (OP_RANK[b.op] ?? 9) || a.position - b.position;
}

/** Like jsonb equality, for the values of fields. */
function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function isEmptyValue(value: unknown): boolean {
  return value === undefined || value === null || value === '' || sameValue(value, []);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Like jsonb_strip_nulls on the first level: a null value empties the field. */
function withoutNulls(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null));
}

/** The values of an app's own fields: the date, the duration and the difficulties are the session's. */
function omitBaseKeys(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).filter(
      ([key]) => !['date', 'duration_min', 'difficulties'].includes(key),
    ),
  );
}

// The fields the screens rely on, as the database gives them at sign-up (spec 10.2).
const SESSION_FIELDS: FieldDef[] = [
  { key: 'date', label: 'Date', kind: 'date', required: true },
  { key: 'duration_min', label: 'Durée', kind: 'number', unit: 'min', min: 0 },
  { key: 'difficulties', label: 'Difficultés', kind: 'long_text' },
];

const GOAL_FIELDS: FieldDef[] = [
  { key: 'year', label: 'Année', kind: 'number', min: 1900, max: 2999 },
  { key: 'target_date', label: 'Date visée', kind: 'date' },
  {
    key: 'status',
    label: 'Statut',
    kind: 'status',
    required: true,
    options: [
      { value: 'open', label: 'Ouvert' },
      { value: 'reached', label: 'Atteint' },
      { value: 'abandoned', label: 'Abandonné' },
    ],
  },
];

const SYSTEM_TYPES: [SystemKind, string, string, FieldDef[]][] = [
  ['session', 'Séance', 'notebook-pen', SESSION_FIELDS],
  ['skill', 'Compétence', 'sprout', []],
  ['goal', 'Objectif', 'flag', GOAL_FIELDS],
  ['source', 'Source', 'file-text', []],
  ['training', 'Entraînement', 'dumbbell', []],
];

/** Captures waiting in "À ranger". */
const PENDING: readonly Capture['status'][] = ['new', 'proposed'];

/** A file as kept here: an entry's, or joined to a capture not filed yet (step 12). */
type StoredFile = Omit<EntryFile, 'entry_id'> & {
  entry_id: string | null;
  capture_id: string | null;
  pages: string[];
};

/**
 * Same behaviour as the database, without a network: the screen tests run on it. Every timestamp
 * is one second after the previous one, so orderings are deterministic.
 */
export function createMemoryRepo(options: { systemTypes?: boolean } = {}): MemoryRepo {
  const spaces = new Map<string, Space>();
  const views = new Map<string, View>();
  /** Where entries sit in tier lists, by `<view>:<entry>`. */
  let placements = new Map<string, TierPlacement>();
  // By space id, '' for the account's dashboard.
  let dashboards = new Map<string, { id: string; space_id: string | null; widgets: Widget[] }>();
  let actions = new Map<string, AiAction>();
  let automations = new Map<string, Automation>();
  const setDashboard = (spaceId: string | null, widgets: Widget[]) => {
    const key = spaceId ?? '';
    dashboards.set(key, {
      id: dashboards.get(key)?.id ?? crypto.randomUUID(),
      space_id: spaceId,
      widgets: clone(widgetsSchema.parse(widgets)),
    });
  };
  let types = new Map<string, EntryType>();
  let typeSpaces = new Map<string, TypeSpace>();
  let entries = new Map<string, StoredEntry>();
  /** The files of the entries, and those joined to a capture not filed yet (step 12). */
  let files = new Map<string, StoredFile>();
  const transcripts = new Map<string, Transcript & { segments: StoredSegment[] }>();
  const storedFiles = new Map<string, Blob>();
  let cleanup: string[] = [];
  const previews = new Map<string, LinkPreview>();
  let githubAccount: GithubAccountRow | null = null;
  let captures = new Map<string, Capture>();
  let proposals = new Map<string, AiProposal>();
  let versions = new Map<string, StoredVersion>();
  let relations = new Map<string, StoredRelation>();
  let skillItems = new Map<string, StoredItem>();
  let trainingItems = new Map<string, StoredTrainingItem>();
  let changes = new Map<string, StoredChange>();
  let dayNotes = new Map<string, DayNote>();
  // Entries whose last change kept a version (the AI, a restore, an undo).
  let lastChangeKept = new Set<string>();
  let clock = Date.parse('2026-12-13T10:00:00Z');
  let profileNotes = '';
  let settings: AiSettings = {
    validation: validationPolicySchema.parse({}),
    ai: aiPreferencesSchema.parse({}),
  };
  let nextStep: NextStepSettings = { off: false, snoozed: {}, done: {} };
  const usage: { feature: string; ok: boolean; input: number; output: number }[] = [];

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

  /**
   * When a change sent later was made, as the device that made it says, while it is applied: like
   * the base's setting damdipedia.changed_at. Null: now.
   */
  let changedAt: string | null = null;

  /** Like private.made_at: null when it cannot have been made then (a clock that is wrong). */
  function madeAt(at: string | undefined): string | null {
    const time = Date.parse(at ?? '');
    return time <= clock && time >= clock - 60 * 86_400_000 ? new Date(time).toISOString() : null;
  }

  function dated(at: string | null, change: () => void): void {
    changedAt = at;
    try {
      change();
    } finally {
      changedAt = null;
    }
  }

  /**
   * When a change kept now was made: never before the last one of its entry, whose changes stay in
   * the order they were applied (private.keep_entry_changes).
   */
  function changeTime(entryId: string): string {
    if (changedAt === null) return now();
    let time = Date.parse(changedAt);
    for (const change of changes.values()) {
      if (change.entry_id === entryId) time = Math.max(time, Date.parse(change.created_at) + 1);
    }
    return new Date(time).toISOString();
  }

  function fileOf(file: StoredFile): EntryFile {
    return {
      id: file.id,
      entry_id: file.entry_id ?? '',
      name: file.name,
      kind: file.kind,
      mime: file.mime,
      size_bytes: file.size_bytes,
      path: file.path,
      extract_status: file.extract_status,
      page_count: file.page_count,
      created_at: file.created_at,
    };
  }

  /** Like the cleanup of the `api` Worker. */
  /** The first picture of an entry whose content is stored, by file id. */
  function firstPicture(entryId: string): string | null {
    let first: StoredFile | null = null;
    for (const file of files.values()) {
      if (file.entry_id !== entryId || file.kind !== 'image') continue;
      if (file.extract_status !== 'skipped') continue;
      if (
        !first ||
        file.created_at.localeCompare(first.created_at) < 0 ||
        (file.created_at === first.created_at && file.id < first.id)
      ) {
        first = file;
      }
    }
    return first?.id ?? null;
  }

  function cleanStoredFiles(): number {
    const count = cleanup.length;
    for (const path of cleanup) storedFiles.delete(path);
    cleanup = [];
    return count;
  }

  function found<T>(value: T | undefined): T {
    if (value === undefined) throw new RepoError('not_found');
    return value;
  }

  function requireName(name: string | undefined): void {
    if (name !== undefined && name.trim() === '') throw new RepoError('invalid', 'empty name');
  }

  /** When a skill was last worked on, as list_skills says it. */
  function lastWorked(entry: StoredEntry, items: StoredItem[]): string | null {
    const moments = [
      ...items.map((item) => item.done_at),
      ...[...relations.values()]
        .filter(
          (relation) =>
            relation.to_id === entry.id &&
            relation.kind === 'evidence_for' &&
            entries.get(relation.from_id)?.deleted_at === null,
        )
        .map((relation) => relation.created_at),
      typeof entry.fields.level_set_at === 'string'
        ? `${entry.fields.level_set_at}T00:00:00.000Z`
        : null,
    ].filter((moment): moment is string => moment !== null);
    return moments.length === 0 ? null : moments.reduce((a, b) => (a > b ? a : b));
  }

  /** A transcript as the app reads it, without its segments. */
  function transcriptOf(stored: Transcript & { segments: StoredSegment[] }): Transcript {
    const { id, entry_id, name, source_kind, language, duration_s, done_s, status, created_at } =
      stored;
    const source_ref = stored.source_ref ?? null;
    const exact_times = stored.exact_times ?? null;
    return {
      id,
      entry_id,
      name,
      source_kind,
      source_ref,
      language,
      duration_s,
      done_s,
      status,
      exact_times,
      created_at,
    };
  }

  /** As save_transcript_part: what was kept from fromS is replaced. */
  function savePart(
    transcript: Transcript & { segments: StoredSegment[] },
    { fromS, segments, doneS, last, language, exactTimes }: TranscriptPart,
  ) {
    if (fromS < 0 || doneS < fromS) throw new RepoError('invalid', 'times');
    transcript.segments = [
      ...transcript.segments.filter((segment) => segment.start_s < fromS),
      ...segments
        .filter((segment) => segment.start_s >= fromS && segment.text.trim() !== '')
        .map((segment) => ({
          id: crypto.randomUUID(),
          start_s: segment.start_s,
          end_s: Math.max(segment.end_s, segment.start_s),
          text: segment.text.trim().slice(0, 5000),
        })),
    ];
    transcript.done_s = doneS;
    transcript.status = last ? 'done' : 'pending';
    transcript.language ??= language?.trim().slice(0, 20) || null;
    // Each chunk can only take it back: SQL's "and", where nobody knows stays so.
    if (fromS === 0) transcript.exact_times = exactTimes ?? null;
    else if (transcript.exact_times === false || exactTimes === false) {
      transcript.exact_times = false;
    } else if (exactTimes === undefined) transcript.exact_times = null;
  }

  /**
   * A thing to know as the app reads it, its resources found again: one whose entry or file went
   * for good is gone, as in the base; one in the trash is hidden.
   */
  function itemOf(stored: StoredItem): SkillItem {
    const { resources = [], ...item } = clone(stored);
    return {
      ...item,
      resources: [...resources]
        .sort((a, b) => a.position - b.position)
        .flatMap((resource): SkillItem['resources'] => {
          const entry = entries.get(resource.entry_id);
          const file = resource.file_id === null ? undefined : files.get(resource.file_id);
          const transcriptId = resource.transcript_id ?? null;
          const transcript = transcriptId === null ? undefined : transcripts.get(transcriptId);
          if (
            !entry ||
            entry.deleted_at !== null ||
            (resource.file_id !== null && !file) ||
            (transcriptId !== null && !transcript)
          )
            return [];
          const seen = entry.fields[LESSON_FIELDS.seen];
          return [
            {
              entry_id: entry.id,
              title: entry.title,
              seen: typeof seen === 'boolean' ? seen : null,
              file_id: file?.id ?? null,
              file_name: file?.name ?? null,
              file_kind: file?.kind ?? null,
              page: file ? resource.page : null,
              transcript_id: transcript?.id ?? null,
              transcript_name: transcript?.name ?? null,
              start_s: transcript ? (resource.start_s ?? null) : null,
            },
          ];
        }),
    };
  }

  /** Adds resources to a thing to know, as add_item_resources does. Returns how many. */
  function addResources(
    item: StoredItem,
    proposed: PathSkill['items'][number]['resources'],
  ): number {
    const resources = (item.resources ??= []);
    let added = 0;
    for (const resource of proposed) {
      const entry = entries.get(resource.entry_id);
      if (!entry || entry.deleted_at !== null) continue;
      const file = resource.file_id === null ? undefined : files.get(resource.file_id);
      const fileId = file && file.entry_id === entry.id ? file.id : null;
      const page = fileId !== null ? resource.page : null;
      const transcript =
        fileId !== null || resource.transcript_id === null
          ? undefined
          : transcripts.get(resource.transcript_id);
      const transcriptId = transcript && transcript.entry_id === entry.id ? transcript.id : null;
      const startS =
        transcriptId !== null && resource.start_s !== null ? Math.floor(resource.start_s) : null;
      if (
        resources.some(
          (other) =>
            other.entry_id === entry.id &&
            other.file_id === fileId &&
            other.page === page &&
            (other.transcript_id ?? null) === transcriptId &&
            (other.start_s ?? null) === startS,
        )
      )
        continue;
      resources.push({
        id: crypto.randomUUID(),
        entry_id: entry.id,
        file_id: fileId,
        page,
        transcript_id: transcriptId,
        start_s: startS,
        position: Math.max(-1, ...resources.map((other) => other.position)) + 1,
        created_at: now(),
      });
      added += 1;
    }
    return added;
  }

  /** A thing to know of a skill: some words, as the base checks them. */
  function requireLabel(label: string): void {
    if (label.trim() === '' || label.length > 300) throw new RepoError('invalid', 'label');
  }

  function propose(typeId: string, spaceId: string): void {
    typeSpaces.set(`${typeId}:${spaceId}`, { type_id: typeId, space_id: spaceId });
  }

  function addSpace(input: SpaceInput & { training_formats?: string[] }): Space {
    const position = Math.max(0, ...[...spaces.values()].map((space) => space.position)) + 1;
    const at = now();
    const space: Space = {
      id: crypto.randomUUID(),
      icon: null,
      notebook_url: null,
      training_formats: [],
      default_view_id: null,
      ...input,
      position,
      archived_at: null,
      created_at: at,
      updated_at: at,
    };
    spaces.set(space.id, space);
    return space;
  }

  /** The goals a new space takes in, as create_space_with_goals does. */
  function takeIn(spaceId: string, goalIds: readonly string[]) {
    for (const id of goalIds) {
      const entry = entries.get(id);
      if (!entry || entry.deleted_at !== null) continue;
      if (types.get(entry.type_id)?.system_kind === 'goal') entry.space_ids.add(spaceId);
    }
  }

  function addType(input: TypeInput): EntryType {
    const at = now();
    const type: EntryType = {
      id: crypto.randomUUID(),
      color: null,
      ...clone(input),
      template: input.template ? clone(input.template) : null,
      system_kind: null,
      app: null,
      display: {},
      created_at: at,
      updated_at: at,
    };
    types.set(type.id, type);
    return type;
  }

  /** A view of a space, last of its views. */
  function addView(
    spaceId: string,
    typeId: string | null,
    name: string,
    layout: ViewLayout,
    config: ViewConfig,
  ): View {
    const position =
      Math.max(
        0,
        ...[...views.values()].filter((view) => view.space_id === spaceId).map((v) => v.position),
      ) + 1;
    const at = now();
    const view = viewSchema.parse({
      id: crypto.randomUUID(),
      space_id: spaceId,
      type_id: typeId,
      name: name.trim(),
      layout,
      config: clone(config),
      position,
      created_at: at,
      updated_at: at,
    });
    views.set(view.id, view);
    return view;
  }

  /** The type of the video lessons, proposed in the space with its gallery: made the first time. */
  function lessonTypeFor(spaceId: string): string {
    let lessonType = [...types.values()]
      .filter((type) => type.system_kind === null && type.name === LESSON_TYPE_NAME)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
    lessonType ??= addType({
      name: LESSON_TYPE_NAME,
      icon: 'tv',
      fields: [
        { key: LESSON_FIELDS.video, label: 'Vidéo', kind: 'youtube' },
        { key: LESSON_FIELDS.order, label: 'Ordre', kind: 'number', min: 1 },
        { key: LESSON_FIELDS.seen, label: 'Vue', kind: 'checkbox' },
      ],
    });
    propose(lessonType.id, spaceId);
    const typeId = lessonType.id;
    if (![...views.values()].some((view) => view.space_id === spaceId && view.type_id === typeId)) {
      addView(spaceId, typeId, 'Leçons vidéo', 'gallery', {
        ...EMPTY_VIEW_CONFIG,
        sort: { key: LESSON_FIELDS.order, dir: 'asc' },
        cover: LESSON_FIELDS.video,
      });
    }
    return typeId;
  }

  /** Every entry keeps a space, but for the goals. Like private.needs_a_space. */
  function needsASpace(typeId: string): boolean {
    return types.get(typeId)?.system_kind !== 'goal';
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

  /** The default session type: the types of the apps are sessions too (plan, line 54). */
  function sessionType(): EntryType {
    const type = [...types.values()].find(
      (candidate) => candidate.system_kind === 'session' && candidate.app === null,
    );
    if (!type) throw new RepoError('not_found', 'session type');
    return type;
  }

  /** A capture not filed yet: the only one whose text changes, or that can be discarded. */
  function newCapture(id: string): Capture {
    const capture = found(captures.get(id));
    if (capture.status !== 'new') throw new RepoError('not_found');
    return capture;
  }

  /** A training outside the trash, as finish_training and review_training find it. */
  function liveTraining(id: string): StoredEntry {
    const entry = entries.get(id);
    if (
      !entry ||
      entry.deleted_at !== null ||
      types.get(entry.type_id)?.system_kind !== 'training'
    ) {
      throw new RepoError('not_found');
    }
    return entry;
  }

  function itemsOf(trainingId: string): StoredTrainingItem[] {
    return [...trainingItems.values()]
      .filter((item) => item.training_id === trainingId)
      .sort((a, b) => a.position - b.position);
  }

  /** « 8 sur 10 justes », as private.training_tally writes it. */
  function tallyOf(trainingId: string): string {
    const results = itemsOf(trainingId).map((item) => item.result);
    const points = formatPoints(results);
    return `${points} sur ${results.length} ${Number(points.replace(',', '.')) >= 2 ? 'justes' : 'juste'}`;
  }

  /** All or nothing, like a database function: on an error, nothing has changed. */
  function transaction<T>(work: () => T): T {
    const saved = structuredClone({
      types,
      typeSpaces,
      entries,
      files,
      captures,
      proposals,
      versions,
      relations,
      skillItems,
      trainingItems,
      changes,
      lastChangeKept,
    });
    try {
      return work();
    } catch (error) {
      ({
        types,
        typeSpaces,
        entries,
        files,
        captures,
        proposals,
        versions,
        relations,
        skillItems,
        trainingItems,
        changes,
        lastChangeKept,
      } = saved);
      throw error;
    }
  }

  /** Deleting an entry removes its links and the proposals about it, as the foreign keys do. */
  function dropFile(id: string): void {
    const file = files.get(id);
    if (!file) return;
    files.delete(id);
    cleanup.push(file.path);
  }

  /**
   * The files of a capture go to its session when it is filed, and come back to it when the filing
   * is undone, as private.move_capture_files does.
   */
  function moveCaptureFiles(captureId: string, entryId: string | null): void {
    for (const file of files.values()) {
      if (file.capture_id === captureId) file.entry_id = entryId;
    }
  }

  /** Joins the rows of files to a capture, their content to come; at most CAPTURE_FILES_MAX. */
  function addCaptureFiles(captureId: string, added: readonly NewCaptureFile[]): void {
    for (const file of added) {
      if (files.has(file.id)) continue;
      files.set(file.id, {
        id: file.id,
        entry_id: null,
        capture_id: captureId,
        name: file.name.trim().slice(0, 255),
        kind: file.kind,
        mime: file.mime,
        size_bytes: file.size_bytes,
        path: `user-a/${file.id}`,
        extract_status: 'uploading',
        page_count: null,
        created_at: now(),
        pages: [],
      });
    }
    const count = [...files.values()].filter((file) => file.capture_id === captureId).length;
    if (count > CAPTURE_FILES_MAX) throw new RepoError('invalid', 'too many files');
  }

  function hasCaptureFiles(captureId: string): boolean {
    return [...files.values()].some((file) => file.capture_id === captureId);
  }

  function deleteEntry(id: string): void {
    entries.delete(id);
    for (const file of [...files.values()]) {
      if (file.entry_id === id) dropFile(file.id);
    }
    for (const transcript of [...transcripts.values()]) {
      if (transcript.entry_id === id) transcripts.delete(transcript.id);
    }
    lastChangeKept.delete(id);
    for (const [key, version] of versions) {
      if (version.entry_id === id) versions.delete(key);
    }
    for (const capture of captures.values()) {
      if (capture.session_entry_id === id) capture.session_entry_id = null;
    }
    for (const [key, relation] of relations) {
      if (relation.from_id === id || relation.to_id === id) relations.delete(key);
    }
    for (const [key, item] of skillItems) {
      if (item.skill_id === id) skillItems.delete(key);
      else if (item.evidence_entry_id === id) item.evidence_entry_id = null;
    }
    for (const [key, item] of trainingItems) {
      if (item.training_id === id) trainingItems.delete(key);
    }
    for (const [key, change] of changes) {
      if (change.entry_id === id) changes.delete(key);
      else if (change.session_id === id) change.session_id = null;
    }
    for (const [key, proposal] of proposals) {
      if (proposal.subject_entry_id === id || proposal.target_entry_id === id) {
        proposals.delete(key);
      }
    }
  }

  function addRelation(fromId: string, toId: string, kind: string): string {
    const existing = [...relations.values()].find(
      (relation) =>
        relation.from_id === fromId && relation.to_id === toId && relation.kind === kind,
    );
    if (existing) return existing.id;
    const id = crypto.randomUUID();
    relations.set(id, { id, from_id: fromId, to_id: toId, kind, created_at: now() });
    linked(fromId, toId, kind);
    return id;
  }

  /** An entry when it is a session, null otherwise: a training is not one. */
  function sessionOnly(id: string | null | undefined): string | null {
    const entry = id == null ? undefined : entries.get(id);
    return entry && types.get(entry.type_id)?.system_kind === 'session' ? entry.id : null;
  }

  /**
   * Like the base's triggers (private.keep_entry_changes): keeps what changed in the state of an
   * entry, with the session that told it, if one did. `before` is null for an entry just made: the
   * numbers it starts with are no change. An undo takes back the changes it undoes.
   */
  function keepChanges(
    entry: StoredEntry,
    before: Record<string, unknown> | null,
    { undone = false, sessionId = null }: { undone?: boolean; sessionId?: string | null } = {},
  ): void {
    const type = types.get(entry.type_id);
    if (!type) return;
    for (const field of trackedFields(type)) {
      const value_before = automationValueOf(type, before ?? {}, field);
      const value_after = automationValueOf(type, entry.fields, field);
      if (value_before === value_after) continue;
      if (before === null && typeof value_after === 'number') continue;
      if (undone) {
        const kept = [...changes.values()].filter(
          (change) => change.entry_id === entry.id && change.field === field,
        );
        const since = kept.findLastIndex((change) => change.value_before === value_after);
        if (since >= 0) for (const change of kept.slice(since)) changes.delete(change.id);
        continue;
      }
      const id = crypto.randomUUID();
      changes.set(id, {
        id,
        entry_id: entry.id,
        field,
        value_before,
        value_after,
        session_id: sessionId,
        created_at: changeTime(entry.id),
      });
    }
  }

  /**
   * Like the base's triggers (private.run_automations): the rules of the entry's type run for an
   * event; a change they make keeps a version, and may set off other rules.
   */
  function automate(
    entryId: string,
    event: AutomationEvent,
    sessionId: string | null = null,
    depth = 0,
  ): void {
    const entry = entries.get(entryId);
    const type = entry ? types.get(entry.type_id) : undefined;
    if (!entry || !type || entry.deleted_at !== null || depth > 5) return;
    const skillType = [...types.values()].find((one) => one.system_kind === 'skill');
    const rules = shownAutomations([...automations.values()], skillType?.id ?? null);
    const next = runAutomations(rules, type, entry.fields, event);
    if (!next) return;
    keepVersion(entry, 'automation');
    const before = entry.fields;
    changeEntry(entry, { fields: next, updated_at: now() });
    keepChanges(entry, before, { sessionId });
    automate(entryId, { trigger: 'field_set', before }, sessionId, depth + 1);
  }

  /**
   * Like private.changed_by_rule: whether a rule, and nothing else since, took a field from one
   * value to another.
   */
  function changedByRule(entryId: string, key: string, from: unknown, to: unknown): boolean {
    const kept = [...versions.values()].filter((version) => version.entry_id === entryId);
    return kept.some(
      (version, index) =>
        version.reason === 'automation' &&
        sameValue(version.snapshot.fields[key], from) &&
        kept.slice(index + 1).every((later) => sameValue(later.snapshot.fields[key], to)),
    );
  }

  /** A link was made: one from a session or a training works on the entry it points to. */
  function linked(fromId: string, toId: string, kind: string): void {
    if (kind !== 'mentions' && kind !== 'evidence_for') return;
    const from = entries.get(fromId);
    const fromKind = from ? types.get(from.type_id)?.system_kind : undefined;
    if (fromKind === 'session' || fromKind === 'training') {
      automate(toId, { trigger: 'worked_on' }, sessionOnly(fromId));
    }
  }

  /** The fields of an entry changed: what moved is kept, and the rules watching a field run. */
  function fieldsChanged(
    entry: StoredEntry,
    before: Record<string, unknown>,
    sessionId: string | null = null,
  ): void {
    if (sameValue(before, entry.fields)) return;
    keepChanges(entry, before, { sessionId });
    automate(entry.id, { trigger: 'field_set', before }, sessionId);
  }

  /** The entries an entry points to: its @ mentions and its entry_ref fields. */
  function pointedIds(entry: StoredEntry): string[] {
    const defs = types.get(entry.type_id)?.fields ?? [];
    return [...new Set([...mentionedIds(entry.content), ...referencedIds(defs, entry.fields)])];
  }

  /**
   * Like the trigger sync_mentions: the entries no longer mentioned nor pointed to by a field lose
   * their link, the new ones get one. Other links stay.
   */
  function syncMentions(entry: StoredEntry, was: string[]): void {
    const is = pointedIds(entry);
    for (const [key, relation] of relations) {
      if (
        relation.from_id === entry.id &&
        relation.kind === 'mentions' &&
        was.includes(relation.to_id) &&
        !is.includes(relation.to_id)
      ) {
        relations.delete(key);
      }
    }
    for (const id of is) {
      if (id !== entry.id && entries.has(id)) addRelation(entry.id, id, 'mentions');
    }
  }

  /** Changes what an entry holds; its links follow its @ mentions and its entry_ref fields. */
  function changeEntry(entry: StoredEntry, patch: Partial<StoredEntry>): void {
    const was = pointedIds(entry);
    Object.assign(entry, patch);
    if ('content' in patch || 'fields' in patch) syncMentions(entry, was);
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

  /** Keeps the state of an entry before a change by the AI, a restore or an undo. */
  function keepVersion(entry: StoredEntry, reason: string, actor: VersionActor = 'user'): string {
    const id = crypto.randomUUID();
    versions.set(id, {
      id,
      entry_id: entry.id,
      snapshot: snapshot(entry),
      actor,
      reason,
      created_at: now(),
    });
    if (reason !== 'edit') lastChangeKept.add(entry.id);
    return id;
  }

  /**
   * A change by hand, as the database's trigger sees it: the state before is kept after a pause,
   * or when the change before was the AI's, a restore or an undo.
   */
  function noteEdit(entry: StoredEntry, patch: Partial<StoredEntry>): void {
    const changed = (['title', 'fields', 'content', 'raw_text'] as const).some(
      (key) => key in patch && !sameValue(patch[key], entry[key]),
    );
    if (!changed) return;
    const paused = clock - Date.parse(entry.updated_at) >= VERSION_PAUSE_MS;
    if (paused || lastChangeKept.has(entry.id)) keepVersion(entry, 'edit');
    lastChangeKept.delete(entry.id);
  }

  function resolveRef(ref: unknown, capture: Capture | null): string | null {
    if (!isObject(ref)) return null;
    if ('session' in ref) return capture?.session_entry_id ?? null;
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

  function captureOf(proposal: AiProposal): Capture | null {
    return proposal.capture_id ? (captures.get(proposal.capture_id) ?? null) : null;
  }

  function applyProposal(proposal: AiProposal, edit: ProposalEdit = {}): void {
    if (proposal.status !== 'pending') throw new RepoError('proposal_decided');
    const capture = captureOf(proposal);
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
        const typeId = String(payload.type_id);
        if (spaceIds.length === 0 && needsASpace(typeId)) throw new RepoError('needs_a_space');
        if (!types.has(typeId)) throw new RepoError('invalid', 'unknown type');
        const ids = knownSpaces(spaceIds);
        const at = now();
        const content = contentWithTemplate(
          isObject(payload.content) ? payload.content : null,
          types.get(typeId)?.template ?? null,
        );
        const entry: StoredEntry = {
          id: crypto.randomUUID(),
          type_id: typeId,
          title: typeof payload.title === 'string' ? payload.title.trim() : '',
          fields: withoutNulls(fields),
          content,
          content_text:
            isObject(payload.content) && typeof payload.content_text === 'string'
              ? payload.content_text
              : '',
          raw_text: null,
          deleted_at: null,
          created_at: at,
          updated_at: at,
          space_ids: new Set(ids),
        };
        entries.set(entry.id, entry);
        for (const spaceId of ids) propose(typeId, spaceId);
        keepChanges(entry, null, { sessionId: capture?.session_entry_id ?? null });
        Object.assign(proposal, decided, { result: { entry_id: entry.id } });
        return;
      }
      case 'update_entry':
      case 'rewrite_entry': {
        const entry = entries.get(proposal.target_entry_id ?? '');
        if (!entry || entry.deleted_at !== null) throw new RepoError('not_found');
        const rewrite = proposal.op === 'rewrite_entry';
        // A rewrite is made from a text: if the text changed since, it would drop the new words.
        if (
          rewrite &&
          entry.content_text !==
            (typeof payload.before_text === 'string' ? payload.before_text : '')
        ) {
          throw new RepoError('entry_changed');
        }
        const versionId = keepVersion(
          entry,
          rewrite ? 'rewrite' : proposal.capture_id === null ? 'enrich' : 'librarian',
          'ai_app',
        );
        const fieldsBefore = entry.fields;
        let result: Record<string, unknown> = { version_id: versionId };
        if (rewrite) {
          changeEntry(entry, {
            content: clone(payload.content),
            content_text: typeof payload.content_text === 'string' ? payload.content_text : '',
            raw_text: entry.raw_text ?? entry.content_text,
          });
        } else if (payload.only_empty === true) {
          // Étoffer fills empty fields only: a value given meanwhile is kept.
          const filled = Object.fromEntries(
            Object.entries(clone(fields)).filter(
              ([key, value]) => value !== null && isEmptyValue(entry.fields[key]),
            ),
          );
          entry.fields = { ...entry.fields, ...filled };
          result = { ...result, filled };
        } else {
          // The pages the values come from merge key by key; a value changed without one loses its.
          const { [FIELD_SOURCES_KEY]: given, ...values } = clone(fields);
          const before = entry.fields[FIELD_SOURCES_KEY];
          const sources = {
            ...Object.fromEntries(
              Object.entries(isObject(before) ? before : {}).filter(([key]) => !(key in values)),
            ),
            ...(isObject(given) ? given : {}),
          };
          const kept = { ...entry.fields };
          delete kept[FIELD_SOURCES_KEY];
          entry.fields = withoutNulls({
            ...kept,
            ...values,
            ...(Object.keys(sources).length > 0 ? { [FIELD_SOURCES_KEY]: sources } : {}),
          });
        }
        entry.updated_at = now();
        Object.assign(proposal, decided, { result });
        fieldsChanged(entry, fieldsBefore, capture?.session_entry_id ?? null);
        return;
      }
      case 'add_field': {
        const type = types.get(String(payload.type_id));
        if (!type || type.system_kind !== null) throw new RepoError('not_found');
        const field = isObject(payload.field) ? payload.field : null;
        const key = typeof field?.key === 'string' ? field.key : '';
        const label = typeof field?.label === 'string' ? field.label.trim() : '';
        if (!field || key === '' || label === '') throw new RepoError('invalid', 'field');
        if (
          type.fields.some(
            (existing) =>
              existing.key === key || existing.label.trim().toLowerCase() === label.toLowerCase(),
          )
        ) {
          // Added meanwhile: there is nothing left to do.
          proposal.status = 'rejected';
          return;
        }
        type.fields = [...type.fields, clone(field) as unknown as FieldDef];
        type.updated_at = now();
        Object.assign(proposal, { status: 'applied', result: { type_id: type.id, key } });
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
          relations.set(relationId, {
            id: relationId,
            from_id: from,
            to_id: to,
            kind,
            created_at: now(),
          });
          linked(from, to, kind);
        }
        Object.assign(proposal, { status: 'applied', result: { relation_id: relationId } });
        return;
      }
      case 'add_evidence': {
        const from = resolveRef({ session: true }, capture);
        const skill = entries.get(String(payload.skill_id));
        if (
          !from ||
          !skill ||
          skill.deleted_at !== null ||
          types.get(skill.type_id)?.system_kind !== 'skill'
        ) {
          proposal.status = 'rejected';
          return;
        }
        const exists = [...relations.values()].some(
          (relation) =>
            relation.from_id === from &&
            relation.to_id === skill.id &&
            relation.kind === 'evidence_for',
        );
        let relationId: string | null = null;
        if (!exists) {
          relationId = crypto.randomUUID();
          const note = typeof payload.note === 'string' ? payload.note.trim() : '';
          relations.set(relationId, {
            id: relationId,
            from_id: from,
            to_id: skill.id,
            kind: 'evidence_for',
            note: note || null,
            created_at: now(),
          });
          linked(from, skill.id, 'evidence_for');
        }
        Object.assign(proposal, { status: 'applied', result: { relation_id: relationId } });
        return;
      }
      case 'create_type': {
        const session = entries.get(resolveRef({ session: true }, capture) ?? '');
        const current = session ? types.get(session.type_id) : undefined;
        if (!session || session.deleted_at !== null || !current) {
          proposal.status = 'rejected';
          return;
        }
        if (current.system_kind !== 'session' || current.app !== null) {
          // The session has the type of an app already: there is nothing left to do.
          proposal.status = 'rejected';
          return;
        }
        const app = typeof payload.app === 'string' ? payload.app.trim().slice(0, 60) : '';
        const name = typeof payload.title === 'string' ? payload.title.trim().slice(0, 80) : '';
        if (app === '' || name === '') throw new RepoError('invalid', 'app type');
        // A type made meanwhile for the same app is used as it is.
        let type = [...types.values()].find(
          (candidate) =>
            candidate.system_kind === 'session' &&
            candidate.app !== null &&
            candidate.app.trim().toLowerCase() === app.toLowerCase(),
        );
        const created = type === undefined;
        if (!type) {
          const own = (Array.isArray(payload.field_defs) ? payload.field_defs : []).filter(
            (def): def is FieldDef =>
              isObject(def) && !current.fields.some((base) => base.key === def.key),
          );
          const at = now();
          type = {
            id: crypto.randomUUID(),
            name,
            icon: current.icon,
            color: current.color,
            system_kind: 'session',
            app,
            fields: [...clone(current.fields), ...clone(own)],
            display: clone(current.display),
            template: isTemplateDoc(payload.template) ? clone(payload.template) : null,
            created_at: at,
            updated_at: at,
          };
          types.set(type.id, type);
        }
        const versionId = keepVersion(session, 'librarian', 'ai_app');
        const fieldsBefore = session.fields;
        changeEntry(session, {
          type_id: type.id,
          title:
            typeof payload.session_title === 'string'
              ? payload.session_title.trim().slice(0, 300)
              : '',
          fields: withoutNulls({ ...session.fields, ...omitBaseKeys(clone(fields)) }),
          updated_at: now(),
        });
        Object.assign(proposal, decided, {
          result: {
            entry_id: session.id,
            type_id: type.id,
            created,
            version_id: versionId,
            type_before: current.id,
          },
        });
        fieldsChanged(session, fieldsBefore);
        return;
      }
      case 'check_item': {
        const item = skillItems.get(String(payload.item_id));
        const skill = item ? entries.get(item.skill_id) : undefined;
        if (!item || !skill || skill.deleted_at !== null || item.done) {
          proposal.status = 'rejected';
          return;
        }
        const before = item.evidence_entry_id;
        Object.assign(item, {
          done: true,
          done_at: now(),
          evidence_entry_id: resolveRef({ session: true }, capture) ?? before,
        });
        Object.assign(proposal, {
          status: 'applied',
          result: { item_id: item.id, evidence_before: before },
        });
        automate(skill.id, { trigger: 'worked_on' }, sessionOnly(item.evidence_entry_id));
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
      case 'update_entry':
      case 'rewrite_entry': {
        const entry = entries.get(proposal.target_entry_id ?? '');
        if (!entry) break;
        if (isObject(result.filled)) {
          // A field filled by Étoffer empties again, unless its value changed since.
          const filled = result.filled;
          const before = entry.fields;
          entry.fields = Object.fromEntries(
            Object.entries(entry.fields).filter(
              ([key, value]) => !(key in filled) || !sameValue(value, filled[key]),
            ),
          );
          entry.updated_at = now();
          keepChanges(entry, before);
          break;
        }
        const version = versions.get(String(result.version_id));
        if (version) {
          // The state being undone is kept too: nothing is lost.
          keepVersion(entry, 'undo');
          const before = entry.fields;
          const { content, content_text, raw_text } = clone(version.snapshot);
          // After a rewrite, only the text comes back: the title and the fields may have changed.
          changeEntry(entry, {
            ...(proposal.op === 'rewrite_entry'
              ? { content, content_text, raw_text }
              : clone(version.snapshot)),
            updated_at: now(),
          });
          keepChanges(entry, before, { undone: true });
        }
        break;
      }
      case 'add_field': {
        // Values given meanwhile stay in the entries, out of sight, and come back with the field.
        const type = types.get(String(result.type_id));
        if (type) type.fields = type.fields.filter((field) => field.key !== result.key);
        break;
      }
      case 'link':
      case 'add_evidence':
        if (typeof result.relation_id === 'string') relations.delete(result.relation_id);
        break;
      case 'create_type': {
        const session = entries.get(String(result.entry_id));
        const version = versions.get(String(result.version_id));
        if (session && version) {
          // The state being undone is kept too: nothing is lost.
          keepVersion(session, 'undo');
          changeEntry(session, {
            ...clone(version.snapshot),
            type_id: typeof result.type_before === 'string' ? result.type_before : session.type_id,
            updated_at: now(),
          });
        }
        // The type made for the app goes too, unless another session uses it now.
        const typeId = String(result.type_id);
        if (
          result.created === true &&
          ![...entries.values()].some((entry) => entry.type_id === typeId)
        ) {
          types.delete(typeId);
        }
        break;
      }
      case 'check_item': {
        const item = skillItems.get(String(result.item_id));
        if (item) {
          Object.assign(item, {
            done: false,
            done_at: null,
            evidence_entry_id:
              typeof result.evidence_before === 'string' ? result.evidence_before : null,
          });
        }
        break;
      }
    }
    Object.assign(proposal, { status: 'pending', result: null });
  }

  function proposalsOf(captureId: string): AiProposal[] {
    return [...proposals.values()]
      .filter((proposal) => proposal.capture_id === captureId)
      .sort((a, b) => a.position - b.position);
  }

  /** Undoes what was applied, latest first. */
  function revertAll(list: AiProposal[]): void {
    list
      .filter((proposal) => proposal.status === 'applied')
      .sort((a, b) => byRank(b, a))
      .forEach(revertProposal);
  }

  function revertApplied(captureId: string): void {
    revertAll(proposalsOf(captureId));
  }

  function typeOfProposal(proposal: AiProposal): string | null {
    if (proposal.op === 'create_entry') {
      return typeof proposal.payload.type_id === 'string' ? proposal.payload.type_id : null;
    }
    return entries.get(proposal.target_entry_id ?? '')?.type_id ?? null;
  }

  /** Like private.is_automatic: what the user lets the AI apply alone (spec 8.4). */
  function isAutomatic(proposal: AiProposal): boolean {
    const policy = settings.validation;
    switch (proposal.op) {
      case 'create_entry':
      case 'update_entry':
      case 'link':
        return policy[proposal.op] === 'auto';
      case 'rewrite_entry':
        return policy.rewrite_entry[typeOfProposal(proposal) ?? ''] === 'auto';
      // Spec 8.4 puts linking, adding evidence and checking a thing to know on one line.
      case 'add_evidence':
      case 'check_item':
        return policy.link === 'auto';
      default:
        return false;
    }
  }

  /**
   * Like private.apply_automatic. Returns how many were applied. Proposals are read again each
   * time: a failed step puts copies back in the maps.
   */
  function applyAutomatic(ids: string[]): number {
    let applied = 0;
    const order = ids
      .map((id) => proposals.get(id))
      .filter((proposal) => proposal !== undefined)
      .sort(byRank)
      .map((proposal) => proposal.id);
    for (const id of order) {
      const proposal = proposals.get(id);
      if (proposal?.status !== 'pending' || !isAutomatic(proposal)) continue;
      if (proposal.op === 'link') {
        const capture = captureOf(proposal);
        if (
          !resolveRef(proposal.payload.from, capture) ||
          !resolveRef(proposal.payload.to, capture)
        )
          continue;
      }
      try {
        // A savepoint, like the database: a change that no longer fits leaves nothing behind.
        transaction(() => applyProposal(proposal));
        applied += 1;
      } catch (error) {
        if (!(error instanceof RepoError)) throw error;
      }
    }
    return applied;
  }

  /** Proposals as stored by the database, from the Worker's input. */
  function storeProposals(
    input: ProposalInput[],
    owner: { capture_id: string | null; subject_entry_id: string | null },
  ): AiProposal[] {
    return input.map((proposal, index) => {
      const stored: AiProposal = {
        id: proposal.id,
        ...owner,
        op: proposal.op,
        target_entry_id: proposal.target_entry_id,
        payload: clone(proposal.payload),
        preview: clone(proposal.preview),
        reason: proposal.reason,
        quote: proposal.quote,
        position: index + 1,
        status: 'pending',
        result: null,
      };
      proposals.set(stored.id, stored);
      return stored;
    });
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
        app: null,
        fields: clone(fields),
        display: {},
        template: null,
        created_at: at,
        updated_at: at,
      });
    }
  }

  const repo: MemoryRepo = {
    async listSpaces() {
      await settle();
      return clone(
        [...spaces.values()].sort(
          (a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at),
        ),
      );
    },

    async createSpace(input: SpaceInput, goalIds = []) {
      await settle();
      requireName(input.name);
      const space = addSpace(input);
      takeIn(space.id, goalIds);
      return clone(space);
    },

    async updateSpace(id, { archived, ...patch }) {
      await settle();
      requireName(patch.name);
      const space = found(spaces.get(id));
      if (patch.notebook_url != null && !isNotebookUrl(patch.notebook_url))
        throw new RepoError('invalid', 'notebook link');
      if (
        patch.training_formats &&
        !patch.training_formats.every((format) =>
          (EXERCISE_KINDS as readonly string[]).includes(format),
        )
      )
        throw new RepoError('invalid', 'training format');
      Object.assign(space, patch, { updated_at: now() });
      if (archived !== undefined) space.archived_at = archived ? now() : null;
      return clone(space);
    },

    async setDefaultView(spaceId, viewId) {
      await settle();
      const space = found(spaces.get(spaceId));
      Object.assign(space, { default_view_id: viewId, updated_at: now() });
      return clone(space);
    },

    async deleteSpace(id) {
      await settle();
      found(spaces.get(id));
      for (const entry of entries.values()) {
        if (entry.space_ids.has(id) && entry.space_ids.size === 1 && needsASpace(entry.type_id)) {
          throw new RepoError('space_not_empty');
        }
      }
      spaces.delete(id);
      dashboards.delete(id);
      for (const [key, action] of actions) if (action.space_id === id) actions.delete(key);
      for (const [key, view] of views) if (view.space_id === id) views.delete(key);
      for (const entry of entries.values()) entry.space_ids.delete(id);
      for (const [key, link] of typeSpaces) if (link.space_id === id) typeSpaces.delete(key);
    },

    async createSpaceWithTypes({
      space: input,
      types: newTypes,
      typeIds,
      views: newViews,
      skills: newSkills = [],
      goalIds = [],
    }) {
      await settle();
      // All or nothing, like the database function: everything is checked before anything is made.
      requireName(input.name);
      for (const type of newTypes) requireName(type.name);
      const proposed = new Set([
        ...newTypes.map((type) => type.id),
        ...typeIds.filter((id) => types.get(id)?.system_kind === null),
      ]);
      for (const view of newViews) {
        requireName(view.name);
        if (!proposed.has(view.typeId)) throw new RepoError('invalid', 'view of another type');
      }
      for (const action of input.actions ?? []) {
        if (action.type_id !== null && !proposed.has(action.type_id)) {
          throw new RepoError('invalid', 'action on a type outside the space');
        }
      }
      for (const rule of input.automations ?? []) {
        if (!proposed.has(rule.type_id)) {
          throw new RepoError('invalid', 'automation on a type outside the space');
        }
      }
      const space = addSpace({
        name: input.name.trim(),
        color: input.color,
        description: input.description?.trim() || null,
        training_formats: [
          ...new Set(
            (input.training_formats ?? []).filter((format) =>
              (EXERCISE_KINDS as readonly string[]).includes(format),
            ),
          ),
        ],
      });
      for (const type of newTypes) {
        propose(addType({ ...type, name: type.name.trim(), icon: type.icon || null }).id, space.id);
      }
      for (const typeId of typeIds) {
        if (types.get(typeId)?.system_kind === null) propose(typeId, space.id);
      }
      for (const view of newViews)
        addView(space.id, view.typeId, view.name, view.layout, view.config);
      if (newSkills.length > 0) {
        const skillType = found(
          [...types.values()].find((candidate) => candidate.system_kind === 'skill'),
        );
        const ids = new Map<string, string>();
        for (const skill of newSkills) {
          const id = await repo.createEntry({
            typeId: skillType.id,
            spaceIds: [space.id],
            title: skill.title.trim(),
          });
          found(entries.get(id)).fields = { level: 0 };
          ids.set(skill.id, id);
          skill.items
            .map((label) => label.trim())
            .filter((label) => label !== '')
            .forEach((label, position) => {
              const item: StoredItem = {
                id: crypto.randomUUID(),
                skill_id: id,
                label,
                position,
                done: false,
                done_at: null,
                evidence_entry_id: null,
                created_at: now(),
              };
              skillItems.set(item.id, item);
            });
        }
        for (const skill of newSkills) {
          const id = ids.get(skill.id);
          const parent = skill.partOf ? ids.get(skill.partOf) : undefined;
          if (!id) continue;
          if (parent) await repo.linkEntries(id, parent, 'part_of');
          for (const before of skill.after) {
            const beforeId = ids.get(before);
            if (beforeId) await repo.linkEntries(beforeId, id, 'prerequisite_of');
          }
        }
      }
      if (input.dashboard && input.dashboard.length > 0) setDashboard(space.id, input.dashboard);
      for (const action of input.actions ?? []) {
        const parsed = aiActionDraftSchema.safeParse({
          ...action,
          space_id: action.type_id === null ? space.id : null,
          result_type_id: null,
        });
        if (!parsed.success) continue;
        const id = crypto.randomUUID();
        actions.set(id, {
          id,
          icon: null,
          builtin: null,
          hidden: false,
          position: actions.size + 1,
          ...parsed.data,
        });
      }
      for (const rule of input.automations ?? []) {
        const parsed = automationDraftSchema.safeParse(rule);
        if (!parsed.success) continue;
        const id = crypto.randomUUID();
        automations.set(id, {
          id,
          builtin: null,
          hidden: false,
          position: automations.size + 1,
          ...clone(parsed.data),
        });
      }
      takeIn(space.id, goalIds);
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
      for (const [key, view] of views) if (view.type_id === id) views.delete(key);
      for (const [key, action] of actions) if (action.type_id === id) actions.delete(key);
      for (const [key, rule] of automations) if (rule.type_id === id) automations.delete(key);
      for (const action of actions.values()) {
        if (action.result_type_id === id) action.result_type_id = null;
      }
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
      const list: SpaceEntry[] = [...entries.values()]
        .filter(
          (entry) =>
            entry.deleted_at === null && entry.space_ids.has(spaceId) && !isSystemEntry(entry),
        )
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map(({ id, type_id, title, fields, created_at, updated_at }) =>
          clone({ id, type_id, title, fields, created_at, updated_at }),
        );
      return list;
    },

    async getEntry(id) {
      await settle();
      const entry = entries.get(id);
      return entry ? detail(entry) : null;
    },

    async createEntry({ typeId, spaceIds, title = '' }) {
      await settle();
      if (spaceIds.length === 0 && needsASpace(typeId)) throw new RepoError('needs_a_space');
      if (!types.has(typeId)) throw new RepoError('invalid', 'unknown type');
      const ids = knownSpaces(spaceIds);
      const at = now();
      const entry: StoredEntry = {
        id: crypto.randomUUID(),
        type_id: typeId,
        title,
        fields: {},
        content: clone(types.get(typeId)?.template ?? null),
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
      noteEdit(entry, patch);
      const before = entry.fields;
      changeEntry(entry, { ...clone(patch), updated_at: now() });
      if (patch.fields !== undefined) fieldsChanged(entry, before);
      return clone(entry.fields);
    },

    async setEntrySpaces(id, spaceIds) {
      await settle();
      const entry = found(entries.get(id));
      if (spaceIds.length === 0 && needsASpace(entry.type_id)) {
        throw new RepoError('needs_a_space');
      }
      entry.space_ids = new Set(knownSpaces(spaceIds));
    },

    async trashEntry(id) {
      await settle();
      const entry = found(entries.get(id));
      entry.deleted_at = now();
      entry.updated_at = entry.deleted_at;
      lastChangeKept.delete(id);
    },

    async listTrash() {
      await settle();
      return [...entries.values()]
        .filter((entry) => entry.deleted_at !== null)
        .sort((a, b) => (b.deleted_at ?? '').localeCompare(a.deleted_at ?? ''))
        .map(({ id, type_id, title, fields, content_text, deleted_at }) =>
          clone({ id, type_id, title, fields, content_text, deleted_at: deleted_at ?? '' }),
        );
    },

    async restoreEntry(id) {
      await settle();
      const entry = found(entries.get(id));
      if (entry.deleted_at === null) throw new RepoError('not_found');
      entry.deleted_at = null;
      entry.updated_at = now();
      lastChangeKept.delete(id);
    },

    async deleteEntryForever(id) {
      await settle();
      if (found(entries.get(id)).deleted_at === null) throw new RepoError('not_found');
      deleteEntry(id);
      // Like the app after the base deleted the rows: the content of its files goes too.
      cleanStoredFiles();
    },

    async listVersions(entryId) {
      await settle();
      return [...versions.values()]
        .filter((version) => version.entry_id === entryId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 100)
        .map(({ id, actor, reason, created_at, snapshot: kept }) =>
          clone({ id, actor, reason, created_at, snapshot: kept }),
        );
    },

    async applyKeptEdit(id, base, patch, at) {
      await settle();
      const entry = found(entries.get(id));
      const baseFields = base.fields;
      const fields = clone(entry.fields);
      let conflict = false;
      if (patch.fields !== undefined) {
        const local = patch.fields;
        for (const key of new Set([...Object.keys(baseFields), ...Object.keys(local)])) {
          if (sameValue(local[key], baseFields[key])) continue;
          if (
            !sameValue(entry.fields[key], baseFields[key]) &&
            !sameValue(entry.fields[key], local[key]) &&
            !changedByRule(id, key, baseFields[key], entry.fields[key])
          )
            conflict = true;
          if (key in local) fields[key] = clone(local[key]);
          else delete fields[key];
        }
      }
      if (patch.title !== undefined && entry.title !== base.title && entry.title !== patch.title)
        conflict = true;
      if (
        patch.content !== undefined &&
        !sameValue(entry.content ?? null, base.content ?? null) &&
        !sameValue(entry.content ?? null, patch.content ?? null)
      )
        conflict = true;
      const change: Partial<StoredEntry> = { fields };
      if (patch.title !== undefined) change.title = patch.title;
      if (patch.content !== undefined) change.content = clone(patch.content);
      if (patch.content_text !== undefined) change.content_text = patch.content_text;
      // The state replaced stays in the history; otherwise, as any change by hand.
      if (conflict) keepVersion(entry, 'offline');
      else noteEdit(entry, change);
      const before = entry.fields;
      dated(madeAt(at), () => {
        changeEntry(entry, { ...change, updated_at: now() });
        if (patch.fields !== undefined) fieldsChanged(entry, before);
      });
      return { conflict, fields: clone(entry.fields) };
    },

    async applyKeptChanges({ checks, places }) {
      await settle();
      // In the order they were made, like the base: the rules they set off follow it.
      for (const { id, done, at } of [...checks].sort((a, b) => a.at.localeCompare(b.at))) {
        const item = skillItems.get(id);
        if (!item || item.done === done) continue;
        const made = madeAt(at);
        const moment = made ?? now();
        // Checked elsewhere since then: an older gesture does not undo it. The clocks of two
        // devices may differ by a few minutes.
        const latest = Date.parse(moment) + 5 * 60_000;
        if (!done && item.done_at !== null && Date.parse(item.done_at) > latest) continue;
        item.done = done;
        item.done_at = done ? moment : null;
        if (done) {
          const proof = sessionOnly(item.evidence_entry_id);
          dated(made, () => automate(item.skill_id, { trigger: 'worked_on' }, proof));
        }
      }
      for (const { view_id, entry_id, tier, rank } of places) {
        const key = `${view_id}:${entry_id}`;
        if (tier === null) placements.delete(key);
        else if (views.get(view_id)?.layout === 'tierlist' && entries.has(entry_id)) {
          placements.set(key, { view_id, entry_id, tier, rank });
        }
      }
    },

    async restoreVersion(versionId) {
      await settle();
      const version = found(versions.get(versionId));
      const entry = entries.get(version.entry_id);
      if (!entry || entry.deleted_at !== null) throw new RepoError('not_found');
      keepVersion(entry, 'restore');
      const before = entry.fields;
      changeEntry(entry, { ...clone(version.snapshot), updated_at: now() });
      keepChanges(entry, before, { undone: true });
    },

    async listPendingCaptures() {
      await settle();
      return clone(
        [...captures.values()]
          .filter((capture) => PENDING.includes(capture.status))
          .sort((a, b) => b.created_at.localeCompare(a.created_at)),
      );
    },

    async createCapture(text, id, added = []) {
      await settle();
      const existing = id === undefined ? undefined : captures.get(id);
      if (existing) return clone(existing);
      return transaction(() => {
        const at = now();
        const capture: Capture = {
          id: id ?? crypto.randomUUID(),
          raw_text: text,
          mode: 'manual',
          status: 'new',
          session_entry_id: null,
          created_at: at,
          updated_at: at,
        };
        // A capture tells something: a text, or at least one file (check_capture_told).
        addCaptureFiles(capture.id, added);
        if (text.trim() === '' && !hasCaptureFiles(capture.id)) {
          throw new RepoError('invalid', 'empty capture');
        }
        captures.set(capture.id, capture);
        return clone(capture);
      });
    },

    async updateCaptureText(id, text, added = []) {
      await settle();
      return transaction(() => {
        const capture = newCapture(id);
        addCaptureFiles(id, added);
        if (text.trim() === '' && !hasCaptureFiles(id)) {
          throw new RepoError('invalid', 'empty capture');
        }
        Object.assign(capture, { raw_text: text, updated_at: now() });
        return clone(capture);
      });
    },

    async storeCaptureFile(file, content) {
      await settle();
      const stored = found(files.get(file.id));
      if (!storedFiles.has(stored.path)) storedFiles.set(stored.path, content);
      if (stored.extract_status === 'uploading') {
        stored.extract_status = stored.kind === 'image' ? 'skipped' : 'pending';
      }
    },

    async listCaptureFiles(captureIds) {
      await settle();
      return [...files.values()]
        .filter(
          (file): file is StoredFile & { capture_id: string } =>
            file.capture_id !== null &&
            captureIds.includes(file.capture_id) &&
            file.extract_status !== 'uploading',
        )
        .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
        .map((file): CaptureFile => ({
          id: file.id,
          capture_id: file.capture_id,
          entry_id: file.entry_id,
          name: file.name,
          kind: file.kind,
          mime: file.mime,
          size_bytes: file.size_bytes,
          path: file.path,
          created_at: file.created_at,
        }));
    },

    async discardCapture(id) {
      await settle();
      const capture = newCapture(id);
      Object.assign(capture, { status: 'discarded', updated_at: now() });
      // Its files go with it (drop_discarded_capture_files).
      for (const file of [...files.values()]) {
        if (file.capture_id === id && file.entry_id === null) dropFile(file.id);
      }
      cleanStoredFiles();
    },

    async fileCaptureAsSession(id, { spaceId, date }) {
      await settle();
      const capture = found(captures.get(id));
      if (capture.status !== 'new') throw new RepoError('capture_filed');
      if (!spaces.has(spaceId)) throw new RepoError('invalid', 'unknown space');
      // Photos only: no paragraph.
      const content = capture.raw_text.trim() === '' ? null : textToDoc(capture.raw_text);
      const at = now();
      const session: StoredEntry = {
        id: crypto.randomUUID(),
        type_id: sessionType().id,
        title: '',
        fields: { date },
        content,
        content_text: content ? docToText(content) : '',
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
      moveCaptureFiles(id, session.id);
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
        // Its files come back to it before its session goes.
        moveCaptureFiles(id, null);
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
        .map((entry) =>
          sessionSummary({
            ...clone(entry),
            space_ids: [...entry.space_ids],
            picture_id: firstPicture(entry.id),
          }),
        )
        .sort(bySessionDate);
    },

    async readDays(from, to, { texts = true } = {}) {
      await settle();
      const length = (dayDate(to).getTime() - dayDate(from).getTime()) / 86_400_000;
      if (length < 0 || length > 400) throw new RepoError('invalid', 'period');
      const within = (day: string) => day >= from && day <= to;
      const dayOf = (moment: string) => localDay(new Date(moment));
      /** The day of a session, as the base reads it; null for one in the trash, or none. */
      const sessionDay = (id: string | null | undefined): string | null => {
        const session = entries.get(sessionOnly(id) ?? '');
        if (!session || session.deleted_at !== null) return null;
        const { date } = session.fields;
        return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
          ? date
          : dayOf(session.created_at);
      };
      const live = (id: string): StoredEntry | null => {
        const entry = entries.get(id);
        return entry && entry.deleted_at === null ? entry : null;
      };
      const days = emptyDays();

      for (const entry of entries.values()) {
        const day = sessionDay(entry.id);
        if (day === null || !within(day)) continue;
        const { duration_min } = entry.fields;
        days.sessions.push({
          id: entry.id,
          day,
          title: entry.title,
          duration_min: typeof duration_min === 'number' ? duration_min : null,
          space_ids: [...entry.space_ids],
          text: texts ? entry.content_text.slice(0, 400) : '',
          picture_id: texts ? firstPicture(entry.id) : null,
          created_at: entry.created_at,
        });
      }

      const items: (DaysData['items'][number] & { at: string })[] = [];
      for (const item of skillItems.values()) {
        if (!item.done || !item.done_at || !live(item.skill_id)) continue;
        const day = sessionDay(item.evidence_entry_id) ?? dayOf(item.done_at);
        if (within(day)) {
          const { id, label, skill_id, done_at } = item;
          items.push({ id, day, entry_id: skill_id, label, at: done_at });
        }
      }
      days.items = items
        .sort((a, b) => a.at.localeCompare(b.at))
        .map(({ at: _at, ...item }) => item);

      // One per entry, field and day, from the first value to the last.
      const moved = new Map<string, DaysData['changes'][number]>();
      for (const change of changes.values()) {
        const entry = live(change.entry_id);
        const day = sessionDay(change.session_id) ?? dayOf(change.created_at);
        if (!entry || !within(day)) continue;
        const { field, value_before: before, value_after: after } = change;
        const key = `${day}:${entry.id}:${field}`;
        const first = moved.get(key);
        if (first) first.after = after;
        else {
          moved.set(key, {
            day,
            entry_id: entry.id,
            field,
            before,
            after,
            now: entry.fields[field] ?? null,
          });
        }
      }
      days.changes = [...moved.values()].filter((change) => change.before !== change.after);

      for (const relation of relations.values()) {
        if (relation.kind !== 'evidence_for' || !live(relation.to_id)) continue;
        const day = sessionDay(relation.from_id);
        if (day === null || !within(day)) continue;
        days.worked.push({
          day,
          entry_id: relation.to_id,
          session_id: relation.from_id,
          note: relation.note ?? null,
        });
      }

      // An entry made from what a session told belongs to its day, like its changes.
      const told = new Map<string, string>();
      for (const proposal of proposals.values()) {
        if (proposal.op !== 'create_entry' || proposal.status !== 'applied') continue;
        const day = sessionDay(captureOf(proposal)?.session_entry_id);
        if (day !== null) told.set(String(proposal.result?.entry_id), day);
      }
      for (const entry of entries.values()) {
        if (entry.deleted_at !== null || isSystemEntry(entry)) continue;
        const day = told.get(entry.id) ?? dayOf(entry.created_at);
        if (within(day)) days.added.push({ day, entry_id: entry.id });
      }

      for (const note of dayNotes.values()) {
        if (within(note.day) && (note.rating !== null || note.note !== '')) {
          days.notes.push({ day: note.day, rating: note.rating, note: note.note });
        }
      }

      const byDay = (a: { day: string }, b: { day: string }) => a.day.localeCompare(b.day);
      for (const list of [
        days.sessions,
        days.items,
        days.changes,
        days.worked,
        days.added,
        days.notes,
      ]) {
        list.sort(byDay);
      }
      const named = new Set(
        [...days.items, ...days.changes, ...days.worked, ...days.added].map((one) => one.entry_id),
      );
      days.entries = [...named].map((id) => {
        const { title, type_id, space_ids } = found(entries.get(id));
        return { id, title, type_id, space_ids: [...space_ids] };
      });
      return clone(days);
    },

    async saveDayNote(day, patch) {
      await settle();
      const { rating, note } = patch;
      if (rating != null && !DAY_RATINGS.includes(rating)) throw new RepoError('invalid', 'rating');
      if (note !== undefined && note.length > DAY_NOTE_MAX) throw new RepoError('invalid', 'note');
      const before = dayNotes.get(day) ?? { day, rating: null, note: '' };
      dayNotes.set(day, { ...before, ...patch });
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
          .sort(byRank);
        for (const proposal of pending) {
          if (accepted.includes(proposal.id)) applyProposal(proposal, edits[proposal.id]);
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
        // The type of the app that told the session, if it has one (plan, line 54).
        const appType = session.type_id ? types.get(session.type_id) : undefined;
        const typed = appType?.system_kind === 'session' && appType.app !== null;
        const fields: Record<string, unknown> = typed
          ? withoutNulls(omitBaseKeys(clone(session.fields ?? {})))
          : {};
        fields.date = session.date;
        if (session.duration_min !== null) fields.duration_min = session.duration_min;
        if (session.difficulties?.trim()) fields.difficulties = session.difficulties.trim();
        const entry: StoredEntry = {
          id: crypto.randomUUID(),
          type_id: typed && appType ? appType.id : sessionType().id,
          title: typed ? (session.title ?? '').trim().slice(0, 300) : '',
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
        syncMentions(entry, []);
        const stored = storeProposals(filed, { capture_id: captureId, subject_entry_id: null });
        // The session exists before the proposals are applied: links start from it.
        Object.assign(capture, { mode: 'ai', session_entry_id: entry.id, updated_at: at });
        moveCaptureFiles(captureId, entry.id);
        // What the user lets the AI do alone is applied at once (spec 8.4); the rest waits.
        const ids = stored.map((proposal) => proposal.id);
        applyAutomatic(ids);
        const pending = ids.some((id) => proposals.get(id)?.status === 'pending');
        capture.status = pending ? 'proposed' : 'done';
        return entry.id;
      });
    },

    async storeEntryProposals({ entryId, kind, proposals: input }) {
      await settle();
      return transaction(() => {
        const entry = entries.get(entryId);
        if (!entry || entry.deleted_at !== null) throw new RepoError('not_found');
        const allowed = input.every((proposal) => {
          const payload = proposal.payload as Record<string, unknown>;
          if (kind === 'rewrite') {
            return proposal.op === 'rewrite_entry' && proposal.target_entry_id === entryId;
          }
          if (proposal.op === 'update_entry') {
            return (
              proposal.target_entry_id === entryId &&
              (kind === 'action' || payload.only_empty === true)
            );
          }
          const from = isObject(payload.from) ? payload.from.entry_id : undefined;
          return proposal.op === 'link' && from === entryId && payload.kind === 'related_to';
        });
        if (!allowed) throw new RepoError('invalid', 'unsupported operation');
        for (const [id, proposal] of proposals) {
          if (
            proposal.subject_entry_id === entryId &&
            proposal.status === 'pending' &&
            (proposal.op === 'rewrite_entry') === (kind === 'rewrite')
          ) {
            proposals.delete(id);
          }
        }
        const ids = storeProposals(input, { capture_id: null, subject_entry_id: entryId }).map(
          (proposal) => proposal.id,
        );
        const applied = applyAutomatic(ids);
        const pending = ids.filter((id) => proposals.get(id)?.status === 'pending').length;
        return { ids, applied, pending };
      });
    },

    logAiUse(feature, { ok = true, input = 100, output = 50 } = {}) {
      usage.push({ feature, ok, input, output });
    },

    passTime(ms) {
      clock += ms;
    },

    async getAiProfileNotes() {
      await settle();
      return profileNotes;
    },

    async saveAiProfileNotes(notes) {
      await settle();
      if (notes.length > 1000) throw new RepoError('invalid', 'too long');
      profileNotes = notes;
    },

    async getAiSettings() {
      await settle();
      return clone(settings);
    },

    async saveAiSettings(patch) {
      await settle();
      settings = clone({ ...settings, ...patch });
    },

    async getNextStepSettings() {
      await settle();
      return clone(nextStep);
    },

    async saveNextStepSettings(value) {
      await settle();
      nextStep = clone(value);
    },

    async getAiUsageToday(): Promise<AiUsageToday> {
      await settle();
      const features = new Map<string, AiUsageToday['features'][number]>();
      for (const use of usage) {
        const line = features.get(use.feature) ?? {
          feature: use.feature,
          calls: 0,
          failed: 0,
          input_tokens: 0,
          output_tokens: 0,
        };
        line.calls += 1;
        if (!use.ok) line.failed += 1;
        line.input_tokens += use.input;
        line.output_tokens += use.output;
        features.set(use.feature, line);
      }
      return {
        since: '2026-12-13T08:00:00+00:00',
        resets_at: '2026-12-14T08:00:00+00:00',
        features: [...features.values()].sort(
          (a, b) => b.calls - a.calls || a.feature.localeCompare(b.feature),
        ),
      };
    },

    async listProposalsById(ids) {
      await settle();
      return clone(
        [...proposals.values()]
          .filter((proposal) => ids.includes(proposal.id))
          .sort((a, b) => a.position - b.position),
      );
    },

    async listEntryProposals(entryId) {
      await settle();
      return clone(
        [...proposals.values()]
          .filter(
            (proposal) => proposal.subject_entry_id === entryId && proposal.status === 'pending',
          )
          .sort((a, b) => a.position - b.position),
      );
    },

    async decideEntryProposals(ids, accepted, edits) {
      await settle();
      transaction(() => {
        const chosen = [...new Set(ids)].map((id) => proposals.get(id));
        if (
          chosen.some((proposal) => proposal?.capture_id !== null || proposal.status !== 'pending')
        ) {
          throw new RepoError('proposal_decided');
        }
        for (const proposal of (chosen as AiProposal[]).sort(byRank)) {
          if (accepted.includes(proposal.id)) applyProposal(proposal, edits[proposal.id]);
          else proposal.status = 'rejected';
        }
      });
    },

    async undoEntryProposals(ids) {
      await settle();
      transaction(() => {
        const chosen = [...proposals.values()].filter(
          (proposal) => ids.includes(proposal.id) && proposal.capture_id === null,
        );
        revertAll(chosen);
        for (const proposal of chosen) {
          if (proposal.status === 'rejected') Object.assign(proposal, { status: 'pending' });
        }
      });
    },

    async listEntryLinks(entryId): Promise<EntryLink[]> {
      await settle();
      const links: EntryLink[] = [];
      for (const relation of relations.values()) {
        const outgoing = relation.from_id === entryId;
        if (!outgoing && relation.to_id !== entryId) continue;
        const other = entries.get(outgoing ? relation.to_id : relation.from_id);
        if (!other || other.deleted_at !== null) continue;
        links.push({
          relation_id: relation.id,
          kind: relation.kind,
          outgoing,
          entry_id: other.id,
          title: other.title,
          type_id: other.type_id,
          fields: clone(other.fields),
          excerpt: other.content_text.slice(0, 600),
          created_at: relation.created_at,
        });
      }
      return links.sort(
        (a, b) =>
          a.created_at.localeCompare(b.created_at) || a.relation_id.localeCompare(b.relation_id),
      );
    },

    async removeLink(relationId) {
      await settle();
      found(relations.get(relationId));
      relations.delete(relationId);
    },

    async findEntries(query, { exclude, typeId, limit = 8 } = {}) {
      await settle();
      const fold = (text: string) =>
        text
          .normalize('NFD')
          .replace(/\p{Diacritic}/gu, '')
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .trim();
      const words = fold(query);
      const starts = (entry: StoredEntry) => words !== '' && fold(entry.title).startsWith(words);
      return [...entries.values()]
        .filter(
          (entry) =>
            entry.deleted_at === null &&
            !isSystemEntry(entry) &&
            entry.id !== exclude &&
            (typeId === undefined || entry.type_id === typeId) &&
            fold(entry.title).includes(words),
        )
        .sort(
          (a, b) =>
            Number(starts(b)) - Number(starts(a)) ||
            b.updated_at.localeCompare(a.updated_at) ||
            a.id.localeCompare(b.id),
        )
        .slice(0, Math.min(Math.max(limit, 1), 20))
        .map(({ id, type_id, title, updated_at }) => ({ id, type_id, title, updated_at }));
    },

    async linkEntries(fromId, toId, kind) {
      await settle();
      if (fromId === toId) throw new RepoError('link_loop');
      for (const id of [fromId, toId]) {
        if (entries.get(id)?.deleted_at !== null) throw new RepoError('not_found');
      }
      const existing = [...relations.values()].find(
        (relation) =>
          relation.kind === kind &&
          ((relation.from_id === fromId && relation.to_id === toId) ||
            (kind === 'related_to' && relation.from_id === toId && relation.to_id === fromId)),
      );
      if (existing) return existing.id;
      if (kind !== 'related_to') {
        // A loop: the new end already leads back to the start through links of the same kind.
        const reached = new Set([toId]);
        for (let grew = true; grew;) {
          grew = false;
          for (const relation of relations.values()) {
            if (
              relation.kind === kind &&
              reached.has(relation.from_id) &&
              !reached.has(relation.to_id)
            ) {
              reached.add(relation.to_id);
              grew = true;
            }
          }
        }
        if (reached.has(fromId)) throw new RepoError('link_loop');
      }
      return addRelation(fromId, toId, kind);
    },

    async searchAll(query, { spaceId, typeId, limit = 20 } = {}) {
      await settle();
      const typed = foldText(query).replace(/\s+/g, ' ').trim();
      const words = (typed.match(WORD) ?? []).filter((word) => !STOP_WORDS.has(word));
      if (typed === '') return [];
      const matches = (text: string) => {
        const tokens = new Set(foldText(text).match(WORD) ?? []);
        return (
          words.length > 0 &&
          words.every((word) => [...tokens].some((token) => wordMatches(word, token)))
        );
      };
      const results: SearchResult[] = [];
      for (const entry of entries.values()) {
        if (entry.deleted_at !== null) continue;
        if (typeId !== undefined && entry.type_id !== typeId) continue;
        if (spaceId !== undefined && !entry.space_ids.has(spaceId)) continue;
        const fieldsText = Object.entries(entry.fields)
          .filter(([key, value]) => key !== '_sources' && typeof value === 'string')
          .map(([, value]) => value as string)
          .join(' ');
        const byTitle = foldText(entry.title).includes(typed);
        const all = `${entry.title} ${fieldsText} ${entry.content_text}`;
        const byText = matches(all);
        if (!byTitle && !byText) continue;
        // Close to ts_rank's order: the title weighs most, then the fields, then the content.
        const textRank = byText
          ? 0.1 * Number(matches(entry.title)) +
            0.04 * Number(matches(fieldsText)) +
            0.02 * Number(matches(entry.content_text)) +
            0.01
          : 0;
        results.push({
          entry_id: entry.id,
          type_id: entry.type_id,
          title: entry.title,
          fields: clone(entry.fields),
          space_ids: [...entry.space_ids],
          excerpt:
            byText && entry.content_text !== '' && matches(entry.content_text)
              ? excerptOf(entry.content_text, words)
              : entry.content_text.slice(0, 160),
          rank: textRank + Number(byTitle),
          updated_at: entry.updated_at,
          file_id: null,
          file_name: null,
          file_kind: null,
          page: null,
          transcript_id: null,
          start_s: null,
        });
      }
      for (const file of files.values()) {
        const entry = file.entry_id === null ? undefined : entries.get(file.entry_id);
        if (!entry || entry.deleted_at !== null) continue;
        if (typeId !== undefined && entry.type_id !== typeId) continue;
        if (spaceId !== undefined && !entry.space_ids.has(spaceId)) continue;
        // Like ts_rank, a page where the words come back often ranks first; three per file.
        file.pages
          .map((text, index) => ({ text, page: index + 1 }))
          .filter(({ text }) => matches(text))
          .map(({ text, page }) => ({
            text,
            page,
            score:
              0.01 *
              words.reduce(
                (sum, word) =>
                  sum +
                  (foldText(text).match(WORD) ?? []).filter((token) => wordMatches(word, token))
                    .length,
                0,
              ),
          }))
          .sort((a, b) => b.score - a.score || a.page - b.page)
          .slice(0, 3)
          .forEach(({ text, page, score }) => {
            results.push({
              entry_id: entry.id,
              type_id: entry.type_id,
              title: entry.title,
              fields: clone(entry.fields),
              space_ids: [...entry.space_ids],
              excerpt: excerptOf(text, words),
              rank: score,
              updated_at: entry.updated_at,
              file_id: file.id,
              file_name: file.name,
              file_kind: file.kind,
              page,
              transcript_id: null,
              start_s: null,
            });
          });
      }
      const score = (text: string) =>
        0.01 *
        words.reduce(
          (sum, word) =>
            sum +
            (foldText(text).match(WORD) ?? []).filter((token) => wordMatches(word, token)).length,
          0,
        );
      for (const transcript of transcripts.values()) {
        const entry = entries.get(transcript.entry_id);
        if (!entry || entry.deleted_at !== null) continue;
        if (typeId !== undefined && entry.type_id !== typeId) continue;
        if (spaceId !== undefined && !entry.space_ids.has(spaceId)) continue;
        // The moments, like the pages of a file: the best three of each transcript.
        transcript.segments
          .filter((segment) => matches(segment.text))
          .map((segment) => ({ segment, rank: score(segment.text) }))
          .sort((a, b) => b.rank - a.rank || a.segment.start_s - b.segment.start_s)
          .slice(0, 3)
          .forEach(({ segment, rank }) => {
            results.push({
              entry_id: entry.id,
              type_id: entry.type_id,
              title: entry.title,
              fields: clone(entry.fields),
              space_ids: [...entry.space_ids],
              excerpt: excerptOf(segment.text, words),
              rank,
              updated_at: entry.updated_at,
              file_id: null,
              file_name: transcript.name,
              file_kind: 'transcript',
              page: null,
              transcript_id: transcript.id,
              start_s: segment.start_s,
            });
          });
      }
      return results
        .sort(
          (a, b) =>
            b.rank - a.rank ||
            b.updated_at.localeCompare(a.updated_at) ||
            a.entry_id.localeCompare(b.entry_id) ||
            (a.page ?? 0) - (b.page ?? 0) ||
            (a.start_s ?? 0) - (b.start_s ?? 0),
        )
        .slice(0, Math.min(Math.max(limit, 1), 50));
    },

    async listViews(spaceId) {
      await settle();
      return [...views.values()]
        .filter((view) => view.space_id === spaceId)
        .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
        .map(clone);
    },

    async createView({ spaceId, typeId, name, layout, config = EMPTY_VIEW_CONFIG }) {
      await settle();
      requireName(name);
      // Like the foreign keys: a known space, and a known type when there is one.
      if (!spaces.has(spaceId)) throw new RepoError('invalid', 'unknown space');
      if (typeId !== null && !types.has(typeId)) throw new RepoError('invalid', 'unknown type');
      return clone(addView(spaceId, typeId, name, layout, config));
    },

    async updateView(id, { name, config }) {
      await settle();
      requireName(name);
      const view = found(views.get(id));
      const next = viewSchema.parse({
        ...view,
        ...(name !== undefined && { name: name.trim() }),
        ...(config !== undefined && { config: clone(config) }),
        updated_at: now(),
      });
      views.set(id, next);
      return clone(next);
    },

    async deleteView(id) {
      await settle();
      found(views.get(id));
      views.delete(id);
      for (const [key, placement] of placements) {
        if (placement.view_id === id) placements.delete(key);
      }
    },

    async listPlacements(viewId) {
      await settle();
      return [...placements.values()]
        .filter((placement) => placement.view_id === viewId)
        .sort((a, b) => a.rank - b.rank || a.entry_id.localeCompare(b.entry_id))
        .map(clone);
    },

    async getDashboard(spaceId) {
      await settle();
      const dashboard = dashboards.get(spaceId ?? '');
      return dashboard ? readWidgets(clone(dashboard.widgets)) : null;
    },

    async saveDashboard(spaceId, widgets) {
      await settle();
      if (spaceId !== null) found(spaces.get(spaceId));
      setDashboard(spaceId, widgets);
    },

    async listActions() {
      await settle();
      return clone([...actions.values()].sort((a, b) => a.position - b.position));
    },

    async saveAction({ id, builtin, draft }) {
      await settle();
      const parsed = aiActionDraftSchema.safeParse(draft);
      if (!parsed.success) throw new RepoError('invalid', parsed.error.message);
      // Like the foreign keys: a type or a space that exists.
      if (parsed.data.type_id !== null) found(types.get(parsed.data.type_id));
      if (parsed.data.space_id !== null) found(spaces.get(parsed.data.space_id));
      if (parsed.data.result_type_id !== null) found(types.get(parsed.data.result_type_id));
      const before =
        builtin !== null
          ? [...actions.values()].find((action) => action.builtin === builtin)
          : id !== null
            ? found(actions.get(id))
            : undefined;
      const action: AiAction = {
        id: before?.id ?? crypto.randomUUID(),
        icon: before?.icon ?? null,
        builtin,
        hidden: false,
        position: before?.position ?? actions.size + 1,
        ...parsed.data,
      };
      actions.set(action.id, action);
      return clone(action);
    },

    async removeAction(action) {
      await settle();
      if (action.builtin === null) {
        actions.delete(found(actions.get(action.id)).id);
        return;
      }
      const stored = [...actions.values()].find((one) => one.builtin === action.builtin);
      const id = stored?.id ?? crypto.randomUUID();
      actions.set(id, { ...clone(action), id, hidden: true });
    },

    async listAutomations() {
      await settle();
      return clone([...automations.values()].sort((a, b) => a.position - b.position));
    },

    async saveAutomation({ id, builtin, draft }) {
      await settle();
      const parsed = automationDraftSchema.safeParse(draft);
      if (!parsed.success) throw new RepoError('invalid', parsed.error.message);
      // Like the foreign key: a type that exists.
      found(types.get(parsed.data.type_id));
      const before =
        builtin !== null
          ? [...automations.values()].find((rule) => rule.builtin === builtin)
          : id !== null
            ? found(automations.get(id))
            : undefined;
      const rule: Automation = {
        id: before?.id ?? crypto.randomUUID(),
        builtin,
        hidden: false,
        position: before?.position ?? automations.size + 1,
        ...clone(parsed.data),
      };
      automations.set(rule.id, rule);
      return clone(rule);
    },

    async removeAutomation(rule) {
      await settle();
      if (rule.builtin === null) {
        automations.delete(found(automations.get(rule.id)).id);
        return;
      }
      const stored = [...automations.values()].find((one) => one.builtin === rule.builtin);
      const id = stored?.id ?? crypto.randomUUID();
      automations.set(id, { ...clone(rule), id, hidden: true });
    },

    async listEntryFiles(entryId) {
      await settle();
      return [...files.values()]
        .filter((file) => file.entry_id === entryId)
        .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
        .map(fileOf);
    },

    async addFile(entryId, file) {
      await settle();
      const type = addedFileType(file.name);
      if (!type || file.size > MAX_FILE_BYTES) throw new RepoError('file_refused');
      found(entries.get(entryId));
      const id = crypto.randomUUID();
      const stored: StoredFile = {
        id,
        entry_id: entryId,
        capture_id: null,
        name: file.name.trim().slice(0, 255),
        kind: type.kind,
        mime: type.contentType,
        size_bytes: file.size,
        path: `user-a/${id}`,
        extract_status: type.kind === 'image' ? ('skipped' as const) : ('pending' as const),
        page_count: null,
        created_at: now(),
        pages: [],
      };
      files.set(id, stored);
      storedFiles.set(stored.path, file);
      return fileOf(stored);
    },

    async readFile(file) {
      await settle();
      return found(storedFiles.get(file.path));
    },

    async saveFilePages(fileId, pages) {
      await settle();
      const file = found(files.get(fileId));
      file.pages = pages.map((text) => text.replace(/\0/g, ''));
      file.extract_status = 'done';
      file.page_count = pages.length;
    },

    async markFileFailed(fileId) {
      await settle();
      found(files.get(fileId)).extract_status = 'failed';
    },

    async deleteFile(fileId) {
      await settle();
      found(files.get(fileId));
      dropFile(fileId);
      cleanStoredFiles();
    },

    async listTranscripts(entryId) {
      await settle();
      return [...transcripts.values()]
        .filter((transcript) => transcript.entry_id === entryId)
        .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
        .map(transcriptOf);
    },

    async transcriptLines(transcriptId) {
      await settle();
      return found(transcripts.get(transcriptId))
        .segments.slice()
        .sort((a, b) => a.start_s - b.start_s || a.id.localeCompare(b.id))
        .map(({ start_s, end_s, text }) => ({ start_s, end_s, text }));
    },

    async startTranscript({ entryId, name, kind, durationS, sourceRef = null }) {
      await settle();
      found(entries.get(entryId));
      const trimmed = name.trim().slice(0, 255);
      if (trimmed === '' || durationS < 0) throw new RepoError('invalid', 'transcript');
      // As transcripts_source_ref_check and transcripts_entry_video_idx.
      if ((kind === 'youtube') !== (sourceRef !== null)) {
        throw new RepoError('invalid', 'transcript');
      }
      if (
        sourceRef !== null &&
        [...transcripts.values()].some(
          (other) => other.entry_id === entryId && other.source_ref === sourceRef,
        )
      ) {
        throw new RepoError('invalid', 'transcript');
      }
      const transcript = {
        id: crypto.randomUUID(),
        entry_id: entryId,
        name: trimmed,
        source_kind: kind,
        source_ref: sourceRef,
        language: null,
        duration_s: durationS,
        done_s: 0,
        status: 'pending' as const,
        exact_times: null,
        created_at: now(),
        segments: [],
      };
      transcripts.set(transcript.id, transcript);
      return transcriptOf(transcript);
    },

    async saveTranscriptPart(transcriptId, part) {
      await settle();
      savePart(found(transcripts.get(transcriptId)), part);
    },

    async replaceTranscript(transcriptId, { segments, language, exactTimes, moves }) {
      await settle();
      const transcript = found(transcripts.get(transcriptId));
      savePart(transcript, {
        fromS: 0,
        segments,
        doneS: transcript.duration_s,
        last: true,
        language,
        exactTimes,
      });
      // As replace_transcript: what led to a moment follows its sentence.
      for (const item of skillItems.values()) {
        const met = new Set<number>();
        item.resources = [...(item.resources ?? [])]
          .sort((a, b) => a.position - b.position)
          .flatMap((resource) => {
            if (resource.transcript_id !== transcriptId || resource.start_s == null) {
              return [resource];
            }
            const at = Math.floor(moveMoment(moves, resource.start_s));
            if (met.has(at)) return [];
            met.add(at);
            return [{ ...resource, start_s: at }];
          });
      }
      const alone = [...transcripts.values()].every(
        (other) => other.id === transcriptId || other.entry_id !== transcript.entry_id,
      );
      for (const item of trainingItems.values()) {
        item.citations = item.citations.map((stored) => {
          const citation = stored as Partial<TrainingCitation>;
          if (
            typeof citation.start_s !== 'number' ||
            citation.entry_id !== transcript.entry_id ||
            !(alone || citation.transcript_id === transcriptId)
          ) {
            return stored;
          }
          const at = moveMoment(moves, citation.start_s);
          return {
            ...citation,
            transcript_id: transcriptId,
            start_s: at,
            label: citation.label?.replace(/\d+(:\d{2}){1,2}$/, formatClock(at)),
          };
        });
      }
    },

    async deleteTranscript(transcriptId) {
      await settle();
      found(transcripts.get(transcriptId));
      transcripts.delete(transcriptId);
    },

    async fileUrl(file, { download = false } = {}) {
      await settle();
      found(storedFiles.get(file.path));
      const name = download ? `?download=${encodeURIComponent(file.name)}` : '';
      return `https://storage.test/${file.path}${name}`;
    },

    async fileUrls(fileIds) {
      await settle();
      const urls: Record<string, string> = {};
      for (const id of fileIds) {
        const file = files.get(id);
        if (file && storedFiles.has(file.path)) urls[id] = `https://storage.test/${file.path}`;
      }
      return urls;
    },

    async entryPictures(entryIds) {
      await settle();
      const pictures: Record<string, string> = {};
      const sorted = [...files.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
      for (const file of sorted) {
        const entryId = file.entry_id;
        if (file.kind !== 'image' || entryId === null || !entryIds.includes(entryId)) continue;
        pictures[entryId] ??= `https://storage.test/${file.path}`;
      }
      return pictures;
    },

    async cleanUpFiles() {
      await settle();
      return cleanStoredFiles();
    },

    async moveFiles() {
      await settle();
      return 0;
    },

    async listSkills() {
      await settle();
      return [...entries.values()]
        .filter(
          (entry) => entry.deleted_at === null && types.get(entry.type_id)?.system_kind === 'skill',
        )
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((entry) => {
          const items = [...skillItems.values()].filter((item) => item.skill_id === entry.id);
          return {
            id: entry.id,
            title: entry.title,
            fields: clone(entry.fields),
            ...readLevel(entry.fields),
            space_ids: [...entry.space_ids],
            items_done: items.filter((item) => item.done).length,
            items_total: items.length,
            evidence_count: [...relations.values()].filter(
              (relation) =>
                relation.to_id === entry.id &&
                relation.kind === 'evidence_for' &&
                entries.get(relation.from_id)?.deleted_at === null,
            ).length,
            last_worked_at: lastWorked(entry, items),
            created_at: entry.created_at,
            updated_at: entry.updated_at,
          };
        });
    },

    async listSkillEvidence(skillId) {
      await settle();
      return [...relations.values()]
        .filter((relation) => relation.kind === 'evidence_for' && relation.to_id === skillId)
        .flatMap((relation) => {
          const entry = entries.get(relation.from_id);
          if (!entry || entry.deleted_at !== null) return [];
          const kind = types.get(entry.type_id)?.system_kind ?? null;
          const date = kind === 'session' ? entry.fields.date : undefined;
          return [
            {
              relation_id: relation.id,
              entry_id: entry.id,
              title: entry.title,
              system_kind: kind,
              day:
                typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
                  ? date
                  : relation.created_at.slice(0, 10),
              note: relation.note ?? null,
              excerpt: entry.content_text.slice(0, 200),
              space_ids: [...entry.space_ids],
              created_at: relation.created_at,
            },
          ];
        })
        .sort((a, b) => b.day.localeCompare(a.day) || b.created_at.localeCompare(a.created_at))
        .map(({ created_at: _created, ...evidence }) => evidence);
    },

    async listSkillLinks() {
      await settle();
      const kept = (id: string) => {
        const entry = entries.get(id);
        const kind = entry && types.get(entry.type_id)?.system_kind;
        return entry?.deleted_at === null && (kind === 'skill' || kind === 'goal');
      };
      return [...relations.values()]
        .filter(
          (relation) =>
            ['prerequisite_of', 'part_of', 'related_to'].includes(relation.kind) &&
            kept(relation.from_id) &&
            kept(relation.to_id),
        )
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map(({ id, from_id, to_id, kind }) => ({ id, from_id, to_id, kind }));
    },

    async listGoals() {
      await settle();
      return [...entries.values()]
        .filter(
          (entry) => entry.deleted_at === null && types.get(entry.type_id)?.system_kind === 'goal',
        )
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((entry) => ({
          id: entry.id,
          title: entry.title,
          space_ids: [...entry.space_ids],
          created_at: entry.created_at,
          ...readGoal(entry.fields),
        }));
    },

    async createGoals({ titles, year, spaceId }) {
      await settle();
      if (titles.length === 0 || titles.length > 100 || titles.some((one) => one.trim() === '')) {
        throw new RepoError('invalid', 'titles');
      }
      const type = found([...types.values()].find((candidate) => candidate.system_kind === 'goal'));
      const spaceIds = spaceId === null ? [] : knownSpaces([spaceId]);
      const ids: string[] = [];
      for (const title of titles) {
        const id = await repo.createEntry({ typeId: type.id, spaceIds, title: title.trim() });
        const goal = found(entries.get(id));
        goal.fields = { status: 'open', ...(year === null ? {} : { year }) };
        keepChanges(goal, null);
        ids.push(id);
      }
      return ids;
    },

    async importPlaylist(spaceId, playlist) {
      await settle();
      // The description of a video becomes the lesson's notes.
      const describe = (lesson: StoredEntry, description = '') => {
        if (description.trim() === '') return;
        lesson.content = textToDoc(description);
        lesson.content_text = docToText(lesson.content);
      };
      if (!spaces.has(spaceId)) throw new RepoError('not_found');
      if (!/^[\w-]{10,64}$/.test(playlist.id)) throw new RepoError('invalid', 'playlist');
      const url = youtubePlaylistUrl(playlist.id);
      const sourceType = found(
        [...types.values()].find((candidate) => candidate.system_kind === 'source'),
      );
      let source = [...entries.values()]
        .filter(
          (entry) =>
            entry.type_id === sourceType.id &&
            entry.deleted_at === null &&
            entry.fields.url === url,
        )
        .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
      if (!source) {
        const id = await repo.createEntry({
          typeId: sourceType.id,
          spaceIds: [spaceId],
          title: (playlist.title.trim() || 'Playlist YouTube').slice(0, 200),
        });
        source = found(entries.get(id));
        source.fields = { source_kind: 'playlist', url };
      } else {
        source.space_ids.add(spaceId);
      }

      const typeId = lessonTypeFor(spaceId);

      let added = 0;
      let kept = 0;
      const lessons: { video_id: string; entry_id: string }[] = [];
      for (const video of playlist.videos) {
        if (!/^[\w-]{11}$/.test(video.video_id)) continue;
        const videoUrl = youtubeVideoUrl(video.video_id);
        const lesson = [...entries.values()]
          .filter(
            (entry) =>
              entry.type_id === typeId &&
              entry.deleted_at === null &&
              entry.fields[LESSON_FIELDS.video] === videoUrl,
          )
          .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
        let lessonId: string;
        if (lesson) {
          const before = lesson.fields;
          lesson.fields = { ...before, [LESSON_FIELDS.order]: video.position };
          keepChanges(lesson, before);
          if (lesson.content === null && lesson.content_text === '') {
            describe(lesson, video.description);
          }
          lessonId = lesson.id;
          kept += 1;
        } else {
          lessonId = await repo.createEntry({
            typeId,
            spaceIds: [spaceId],
            title: (video.title.trim() || video.video_id).slice(0, 200),
          });
          found(entries.get(lessonId)).fields = {
            [LESSON_FIELDS.video]: videoUrl,
            [LESSON_FIELDS.order]: video.position,
            [LESSON_FIELDS.seen]: false,
          };
          describe(found(entries.get(lessonId)), video.description);
          added += 1;
        }
        addRelation(lessonId, source.id, 'part_of');
        lessons.push({ video_id: video.video_id, entry_id: lessonId });
      }
      return { source_id: source.id, type_id: typeId, added, kept, lessons };
    },

    async importVideo(spaceId, video) {
      await settle();
      if (!spaces.has(spaceId)) throw new RepoError('not_found');
      if (!/^[\w-]{11}$/.test(video.video_id)) throw new RepoError('invalid', 'video');
      const typeId = lessonTypeFor(spaceId);
      const videoUrl = youtubeVideoUrl(video.video_id);
      const lesson = [...entries.values()]
        .filter(
          (entry) =>
            entry.type_id === typeId &&
            entry.deleted_at === null &&
            entry.fields[LESSON_FIELDS.video] === videoUrl,
        )
        .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
      if (lesson) {
        lesson.space_ids.add(spaceId);
        return { entry_id: lesson.id, type_id: typeId, added: false };
      }
      const id = await repo.createEntry({
        typeId,
        spaceIds: [spaceId],
        title: (video.title.trim() || video.video_id).slice(0, 200),
      });
      const created = found(entries.get(id));
      created.fields = { [LESSON_FIELDS.video]: videoUrl, [LESSON_FIELDS.seen]: false };
      if (video.description?.trim()) {
        created.content = textToDoc(video.description);
        created.content_text = docToText(created.content);
      }
      return { entry_id: id, type_id: typeId, added: true };
    },

    async applySourcePath(spaceId, sourceId, skills) {
      await settle();
      if (!spaces.has(spaceId)) throw new RepoError('not_found');
      const source = entries.get(sourceId);
      if (!source || source.deleted_at !== null) throw new RepoError('not_found');
      const skillType = found(
        [...types.values()].find((candidate) => candidate.system_kind === 'skill'),
      );
      const ids = new Map<string, string>();
      const order: string[] = [];
      let created = 0;
      let added = 0;
      let resourceCount = 0;
      for (const skill of skills) {
        let skillId: string;
        if (skill.existing_id !== null) {
          const existing = entries.get(skill.existing_id);
          if (!existing || existing.deleted_at !== null || existing.type_id !== skillType.id)
            continue;
          skillId = existing.id;
        } else {
          if (skill.title.trim() === '') continue;
          skillId = await repo.createEntry({
            typeId: skillType.id,
            spaceIds: [spaceId],
            title: skill.title.trim().slice(0, 200),
          });
          found(entries.get(skillId)).fields = { level: 0 };
          addRelation(sourceId, skillId, 'related_to');
          created += 1;
        }
        ids.set(skill.id, skillId);
        if (!order.includes(skillId)) order.push(skillId);
        const own = [...skillItems.values()].filter((item) => item.skill_id === skillId);
        let position = Math.max(-1, ...own.map((item) => item.position)) + 1;
        for (const proposed of skill.items) {
          let target: StoredItem | undefined;
          if (proposed.existing_item_id !== null) {
            // A thing to know already there, of a skill outside the trash: it gets the resources.
            target = skillItems.get(proposed.existing_item_id);
            if (!target || entries.get(target.skill_id)?.deleted_at !== null) continue;
          } else {
            const label = proposed.label.trim().slice(0, 300);
            if (label === '') continue;
            target = [...skillItems.values()]
              .filter(
                (item) =>
                  item.skill_id === skillId &&
                  item.label.trim().toLowerCase() === label.toLowerCase(),
              )
              .sort((a, b) => a.position - b.position)[0];
            if (!target) {
              target = {
                id: crypto.randomUUID(),
                skill_id: skillId,
                label,
                position,
                done: false,
                done_at: null,
                evidence_entry_id: null,
                created_at: now(),
              };
              skillItems.set(target.id, target);
              position += 1;
              added += 1;
            }
          }
          resourceCount += addResources(target, proposed.resources);
        }
      }
      // The links, once every skill exists; one that would make a loop is left out.
      const link = async (from: string, to: string, kind: LinkKind) => {
        try {
          await repo.linkEntries(from, to, kind);
        } catch (error) {
          if (!(error instanceof RepoError && error.code === 'link_loop')) throw error;
        }
      };
      for (const skill of skills) {
        const id = ids.get(skill.id);
        if (id === undefined) continue;
        const parent = skill.part_of === null ? undefined : ids.get(skill.part_of);
        if (parent !== undefined) await link(id, parent, 'part_of');
        for (const before of skill.after) {
          const other = ids.get(before);
          if (other !== undefined) await link(other, id, 'prerequisite_of');
        }
      }
      return { skill_ids: order, created, items: added, resources: resourceCount };
    },

    async listNextLessons() {
      await settle();
      const order = (entry: StoredEntry) => {
        const value = entry.fields[LESSON_FIELDS.order];
        return typeof value === 'number' ? value : Number.POSITIVE_INFINITY;
      };
      const lessons: NextLesson[] = [];
      for (const source of entries.values()) {
        if (
          source.deleted_at !== null ||
          types.get(source.type_id)?.system_kind !== 'source' ||
          source.fields.source_kind !== 'playlist'
        )
          continue;
        const open = [...relations.values()]
          .filter((relation) => relation.to_id === source.id && relation.kind === 'part_of')
          .map((relation) => entries.get(relation.from_id))
          .filter(
            (entry): entry is StoredEntry =>
              entry !== undefined &&
              entry.deleted_at === null &&
              entry.fields[LESSON_FIELDS.seen] !== true,
          )
          .sort(
            (a, b) =>
              order(a) - order(b) ||
              a.created_at.localeCompare(b.created_at) ||
              a.id.localeCompare(b.id),
          );
        const next = open[0];
        if (!next) continue;
        lessons.push({
          playlist_id: source.id,
          playlist_title: source.title,
          space_ids: [...source.space_ids],
          lesson_id: next.id,
          lesson_title: next.title,
          lesson_fields: clone(next.fields),
          remaining: open.length,
        });
      }
      return lessons.sort(
        (a, b) =>
          a.playlist_title.localeCompare(b.playlist_title) ||
          a.playlist_id.localeCompare(b.playlist_id),
      );
    },

    async createSkill({ spaceId, title }) {
      await settle();
      const type = found(
        [...types.values()].find((candidate) => candidate.system_kind === 'skill'),
      );
      const id = await repo.createEntry({
        typeId: type.id,
        spaceIds: [spaceId],
        title: title.trim(),
      });
      found(entries.get(id)).fields = { level: 0 };
      return id;
    },

    async listSkillItems(skillId) {
      await settle();
      return [...skillItems.values()]
        .filter((item) => item.skill_id === skillId)
        .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
        .map(itemOf);
    },

    async listOpenSkillItems() {
      await settle();
      return [...skillItems.values()]
        .filter((item) => !item.done)
        .sort(
          (a, b) =>
            a.skill_id.localeCompare(b.skill_id) ||
            a.position - b.position ||
            a.created_at.localeCompare(b.created_at),
        )
        .map(itemOf);
    },

    async addSkillItem(skillId, label) {
      await settle();
      const skill = found(entries.get(skillId));
      if (types.get(skill.type_id)?.system_kind !== 'skill') throw new RepoError('invalid');
      requireLabel(label);
      const position =
        Math.max(
          0,
          ...[...skillItems.values()].filter((i) => i.skill_id === skillId).map((i) => i.position),
        ) + 1;
      const item: StoredItem = {
        id: crypto.randomUUID(),
        skill_id: skillId,
        label: label.trim(),
        position,
        done: false,
        done_at: null,
        evidence_entry_id: null,
        created_at: now(),
      };
      skillItems.set(item.id, item);
      return itemOf(item);
    },

    async updateSkillItem(id, { label, done }) {
      await settle();
      const item = found(skillItems.get(id));
      if (label !== undefined) {
        requireLabel(label);
        item.label = label.trim();
      }
      if (done !== undefined && done !== item.done) {
        item.done = done;
        item.done_at = done ? now() : null;
        if (done) {
          automate(item.skill_id, { trigger: 'worked_on' }, sessionOnly(item.evidence_entry_id));
        }
      }
      return itemOf(item);
    },

    async deleteSkillItem(id) {
      await settle();
      found(skillItems.get(id));
      skillItems.delete(id);
    },

    async reorderSkillItems(skillId, ids) {
      await settle();
      ids.forEach((id, index) => {
        const item = skillItems.get(id);
        if (item?.skill_id === skillId) item.position = index + 1;
      });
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
      await settle();
      if (!spaces.has(spaceId)) throw new RepoError('invalid', 'unknown space');
      if (title.trim() === '' || title.length > 300) throw new RepoError('invalid', 'title');
      if (items.length === 0 || items.length > TRAINING_MAX_ITEMS) {
        throw new RepoError('invalid', 'items');
      }
      const type = found(
        [...types.values()].find((candidate) => candidate.system_kind === 'training'),
      );
      for (const id of targetIds) if (!entries.has(id)) throw new RepoError('invalid', 'target');
      const at = now();
      const training: StoredEntry = {
        id: crypto.randomUUID(),
        type_id: type.id,
        title: title.trim(),
        fields: {
          format,
          generator,
          knowledge,
          ...(difficulty && { difficulty }),
          status: 'in_progress',
        },
        content: null,
        content_text: '',
        raw_text: null,
        deleted_at: null,
        created_at: at,
        updated_at: at,
        space_ids: new Set([spaceId]),
      };
      entries.set(training.id, training);
      for (const id of new Set(targetIds)) addRelation(training.id, id, 'mentions');
      items.forEach((item, index) => {
        const id = crypto.randomUUID();
        trainingItems.set(id, {
          id,
          training_id: training.id,
          position: index + 1,
          kind: item.kind,
          prompt: clone(item.prompt),
          expected: clone(item.expected),
          rubric: item.rubric?.trim() || null,
          targets: [...item.targets],
          citations: clone(item.citations ?? []),
          answer: null,
          answer_file_id: null,
          result: null,
          self_assessed: false,
          feedback: null,
          answered_at: null,
          created_at: at,
        });
      });
      return training.id;
    },

    async getTraining(id) {
      await settle();
      const entry = entries.get(id);
      if (!entry || types.get(entry.type_id)?.system_kind !== 'training') return null;
      const targets = [...relations.values()]
        .filter((relation) => relation.from_id === id && relation.kind === 'mentions')
        .map((relation) => relation.to_id);
      return clone(readTraining(entry, [...entry.space_ids], targets, itemsOf(id)));
    },

    async answerTrainingItem(id, answer, result, fileId = null) {
      await settle();
      const item = found(trainingItems.get(id));
      if (entries.get(item.training_id)?.fields.status === 'done') {
        throw new RepoError('training_done');
      }
      if (fileId !== null && !files.has(fileId)) throw new RepoError('invalid', 'file');
      Object.assign(item, {
        answer: { ...answer },
        answer_file_id: fileId,
        result,
        // An answer waiting for the AI has no time yet, as in the database.
        answered_at: result === null ? null : (item.answered_at ?? now()),
      });
    },

    async correctTraining(id, corrections) {
      await settle();
      return transaction(() => {
        const training = liveTraining(id);
        if (training.fields.status === 'done') throw new RepoError('training_done');
        const done = new Set<string>();
        for (const correction of corrections) {
          const item = trainingItems.get(correction.item_id);
          if (!item || item.training_id !== id || item.result !== null || done.has(item.id)) {
            continue;
          }
          done.add(item.id);
          const fileId =
            correction.file_id !== null && files.get(correction.file_id)?.entry_id === id
              ? correction.file_id
              : item.answer_file_id;
          Object.assign(item, {
            result: correction.result,
            feedback: correction.feedback?.trim() || null,
            answer:
              correction.read?.trim() && item.answer
                ? { ...item.answer, read: correction.read.trim() }
                : item.answer,
            answer_file_id: fileId,
            answered_at: now(),
          });
        }
        return done.size;
      });
    },

    async finishTraining(id, { date, durationMin }) {
      await settle();
      return transaction(() => {
        const training = liveTraining(id);
        if (training.fields.status === 'done') throw new RepoError('training_done');
        if (durationMin !== null && (durationMin < 0 || durationMin > 1440)) {
          throw new RepoError('invalid', 'duration');
        }
        const at = now();
        for (const item of itemsOf(id)) {
          if (item.result === null) Object.assign(item, { result: 'skipped', answered_at: at });
        }
        const summary = tallyOf(id);
        const content = {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Entraînement ' },
                { type: 'mention', attrs: { id, label: training.title } },
                { type: 'text', text: ` : ${summary}.` },
              ],
            },
          ],
        };
        const session: StoredEntry = {
          id: crypto.randomUUID(),
          type_id: sessionType().id,
          title: '',
          fields: { date, ...(durationMin !== null && { duration_min: durationMin }) },
          content,
          content_text: `Entraînement ${training.title} : ${summary}.`,
          raw_text: null,
          deleted_at: null,
          created_at: at,
          updated_at: at,
          space_ids: new Set(training.space_ids),
        };
        entries.set(session.id, session);
        syncMentions(session, []);
        training.fields = {
          ...training.fields,
          status: 'done',
          score: trainingScore(itemsOf(id).map((item) => item.result)),
          session_id: session.id,
        };
        training.updated_at = at;
        return session.id;
      });
    },

    async reviewTraining(id, { skillIds, itemIds }) {
      await settle();
      transaction(() => {
        const training = liveTraining(id);
        if (training.fields.status !== 'done') throw new RepoError('invalid', 'not finished');
        if (training.fields.reviewed === true) throw new RepoError('training_done');
        const sessionId = training.fields.session_id;
        const session = typeof sessionId === 'string' ? entries.get(sessionId) : undefined;
        const proof = session && session.deleted_at === null ? session.id : id;
        const note = `Entraînement : ${tallyOf(id)}.`;
        for (const skillId of new Set(skillIds)) {
          const skill = entries.get(skillId);
          if (!skill || skill.deleted_at !== null) continue;
          if (types.get(skill.type_id)?.system_kind !== 'skill') continue;
          const relation = found(relations.get(addRelation(proof, skillId, 'evidence_for')));
          relation.note = note;
        }
        for (const itemId of itemIds) {
          const item = skillItems.get(itemId);
          if (item && !item.done) {
            Object.assign(item, { done: true, done_at: now(), evidence_entry_id: proof });
            automate(item.skill_id, { trigger: 'worked_on' }, sessionOnly(proof));
          }
        }
        training.fields = { ...training.fields, reviewed: true };
      });
    },

    async listLinkPreviews(kind, refs) {
      await settle();
      return refs.flatMap((ref) => {
        const preview = previews.get(`${kind}:${ref}`);
        return preview ? [clone(preview)] : [];
      });
    },

    async saveLinkPreview(input) {
      await settle();
      const preview: LinkPreview = { ...clone(input), fetched_at: now() };
      previews.set(`${input.kind}:${input.ref}`, preview);
      return clone(preview);
    },

    keepGithubAccount(account) {
      githubAccount = { ...clone(account), updated_at: now() };
    },

    async getGithubAccount() {
      await settle();
      return githubAccount ? clone(githubAccount) : null;
    },

    async removeGithubAccount() {
      await settle();
      githubAccount = null;
    },

    storedFileCount() {
      return storedFiles.size;
    },

    async exportTables() {
      await settle();
      const rows = <T extends object>(values: Iterable<T>) =>
        [...values].map((value) => clone(value) as unknown as Record<string, unknown>);
      const tables = emptyExportTables();
      tables.spaces = rows(spaces.values());
      tables.entry_types = rows(types.values());
      tables.type_spaces = rows(typeSpaces.values());
      tables.entries = [...entries.values()].map(({ space_ids: _spaces, ...entry }) =>
        clone(entry),
      );
      tables.entry_spaces = [...entries.values()].flatMap((entry) =>
        [...entry.space_ids].map((space_id) => ({ entry_id: entry.id, space_id })),
      );
      tables.relations = rows(relations.values());
      tables.skill_items = [...skillItems.values()].map(({ resources: _resources, ...item }) =>
        clone(item),
      );
      tables.skill_item_resources = [...skillItems.values()].flatMap((item) =>
        (item.resources ?? []).map((resource) => ({ ...clone(resource), item_id: item.id })),
      );
      tables.entry_versions = rows(versions.values());
      tables.entry_changes = rows(changes.values());
      tables.day_notes = rows(dayNotes.values());
      tables.files = [...files.values()].map(({ pages: _pages, ...file }) => ({
        ...clone(file),
        bucket: 'files',
      }));
      tables.file_pages = [...files.values()].flatMap((file) =>
        file.pages.map((text, index) => ({ file_id: file.id, page: index + 1, text })),
      );
      tables.transcripts = rows([...transcripts.values()].map(transcriptOf));
      tables.transcript_segments = [...transcripts.values()].flatMap((transcript) =>
        transcript.segments.map((segment) => ({
          ...clone(segment),
          transcript_id: transcript.id,
        })),
      );
      tables.training_items = rows(trainingItems.values());
      tables.views = rows(views.values());
      tables.tierlist_placements = rows(placements.values());
      tables.dashboards = rows(dashboards.values());
      tables.ai_actions = rows(actions.values());
      tables.automations = rows(automations.values());
      tables.captures = rows(captures.values());
      tables.ai_proposals = rows(proposals.values());
      tables.link_previews = rows(previews.values());
      tables.ai_profile = profileNotes ? [{ notes: profileNotes }] : [];
      tables.user_settings = [{ ...clone(settings), ui: { next_step: clone(nextStep) } }];
      return tables;
    },

    async importBackup(mode, tables) {
      await settle();
      // Same rule as the base: the rows the account still has stay, the others come back.
      if (mode === 'replace') {
        spaces.clear();
        views.clear();
        placements = new Map();
        dashboards = new Map();
        actions = new Map();
        automations = new Map();
        types = new Map();
        typeSpaces = new Map();
        for (const id of [...files.keys()]) dropFile(id);
        transcripts.clear();
        entries = new Map();
        relations = new Map();
        skillItems = new Map();
        trainingItems = new Map();
        versions = new Map();
        changes = new Map();
        dayNotes = new Map();
        captures = new Map();
        proposals = new Map();
        previews.clear();
      }
      const counts: ImportCounts = {};
      const add = <T>(
        table: ExportTable,
        store: Map<string, T>,
        rows: ExportRow[],
        key: (row: ExportRow) => string,
      ) => {
        let count = 0;
        for (const row of rows) {
          const id = key(row);
          if (store.has(id)) continue;
          store.set(id, clone(row) as unknown as T);
          count += 1;
        }
        counts[table] = count;
      };
      const id = (row: ExportRow) => String(row.id);
      add('spaces', spaces, tables.spaces, id);
      add('entry_types', types, tables.entry_types, id);
      add(
        'type_spaces',
        typeSpaces,
        tables.type_spaces,
        (row) => `${String(row.type_id)}:${String(row.space_id)}`,
      );
      const spacesOf = new Map<string, string[]>();
      for (const row of tables.entry_spaces) {
        const entryId = String(row.entry_id);
        spacesOf.set(entryId, [...(spacesOf.get(entryId) ?? []), String(row.space_id)]);
      }
      let entryCount = 0;
      for (const row of tables.entries) {
        if (entries.has(id(row))) continue;
        entries.set(id(row), {
          ...(clone(row) as unknown as Omit<StoredEntry, 'space_ids'>),
          space_ids: new Set(spacesOf.get(id(row)) ?? []),
        });
        entryCount += 1;
      }
      counts.entries = entryCount;
      add('relations', relations, tables.relations, id);
      add('skill_items', skillItems, tables.skill_items, id);
      let resourceRows = 0;
      for (const row of tables.skill_item_resources) {
        const item = skillItems.get(String(row.item_id));
        const resource = clone(row) as unknown as StoredResource & { item_id?: string };
        delete resource.item_id;
        if (!item || item.resources?.some((other) => other.id === resource.id)) continue;
        (item.resources ??= []).push(resource);
        resourceRows += 1;
      }
      counts.skill_item_resources = resourceRows;
      add('entry_versions', versions, tables.entry_versions, id);
      add('entry_changes', changes, tables.entry_changes, id);
      add('day_notes', dayNotes, tables.day_notes, (row) => String(row.day));
      let fileCount = 0;
      for (const row of tables.files) {
        if (files.has(id(row))) continue;
        const file = clone(row);
        delete file.bucket;
        const pages = tables.file_pages
          .filter((page) => page.file_id === row.id)
          .sort((one, two) => Number(one.page) - Number(two.page))
          .map((page) => String(page.text));
        const stored = file as unknown as StoredFile;
        // Saved before step 12: without capture_id.
        files.set(id(row), { ...stored, capture_id: stored.capture_id ?? null, pages });
        cleanup = cleanup.filter((path) => path !== row.path);
        fileCount += 1;
      }
      counts.files = fileCount;
      let transcriptCount = 0;
      for (const row of tables.transcripts) {
        if (transcripts.has(id(row))) continue;
        const segments = tables.transcript_segments
          .filter((segment) => segment.transcript_id === row.id)
          .map((segment) => {
            const kept = clone(segment);
            delete kept.transcript_id;
            return kept as unknown as StoredSegment;
          });
        transcripts.set(id(row), { ...(clone(row) as unknown as Transcript), segments });
        transcriptCount += 1;
      }
      counts.transcripts = transcriptCount;
      add('training_items', trainingItems, tables.training_items, id);
      add('views', views, tables.views, id);
      add(
        'tierlist_placements',
        placements,
        tables.tierlist_placements,
        (row) => `${String(row.view_id)}:${String(row.entry_id)}`,
      );
      add('dashboards', dashboards, tables.dashboards, (row) =>
        typeof row.space_id === 'string' ? row.space_id : '',
      );
      // An action of the app already changed here stays as it is (one per key, as in the base).
      const builtins = new Set([...actions.values()].map((action) => action.builtin));
      add(
        'ai_actions',
        actions,
        tables.ai_actions.filter(
          (row) => row.builtin === null || !builtins.has(row.builtin as never),
        ),
        id,
      );
      const givenRules = new Set([...automations.values()].map((rule) => rule.builtin));
      add(
        'automations',
        automations,
        tables.automations.filter(
          (row) => row.builtin === null || !givenRules.has(row.builtin as never),
        ),
        id,
      );
      add('captures', captures, tables.captures, id);
      add('ai_proposals', proposals, tables.ai_proposals, id);
      add(
        'link_previews',
        previews,
        tables.link_previews,
        (row) => `${String(row.kind)}:${String(row.ref)}`,
      );
      return counts;
    },

    async restoreFile(path, content) {
      await settle();
      if (storedFiles.has(path)) return 'exists';
      storedFiles.set(path, content);
      return 'stored';
    },

    async getEntryTitles(ids) {
      await settle();
      return ids.flatMap((id) => {
        const entry = entries.get(id);
        return entry
          ? [{ id, title: entry.title, type_id: entry.type_id, deleted: entry.deleted_at !== null }]
          : [];
      });
    },
  };
  return repo;
}

/** Letters and digits: the words of a text, as the database splits them. */
const WORD = /[\p{L}\p{N}]+/gu;

/** Common French words the database search leaves out (folded). */
const STOP_WORDS = new Set(
  'a au aux avec ce ces d dans de des du elle en et eux il je l la le les leur lui m ma mais me meme mes moi mon n ne nos notre nous on ou par pas pour qu que qui s sa se ses son sur t ta te tes toi ton tu un une vos votre vous y'.split(
    ' ',
  ),
);

function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

/** A rough French stem: the plural mark dropped. */
function stemOf(word: string): string {
  return word.length > 3 ? word.replace(/[sx]$/, '') : word;
}

/** A word typed matches the start of a word, or the same word in another form. */
function wordMatches(word: string, token: string): boolean {
  return token.startsWith(word) || stemOf(token) === stemOf(word);
}

/** Up to 22 words around the first word found, the words found between the excerpt marks. */
function excerptOf(text: string, words: string[]): string {
  const tokens = [...text.matchAll(WORD)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    found: words.some((word) => wordMatches(word, foldText(match[0]))),
  }));
  const first = Math.max(
    tokens.findIndex((token) => token.found),
    0,
  );
  const from = Math.max(first - 8, 0);
  const shown = tokens.slice(from, from + 22);
  let excerpt = '';
  let at = shown[0]?.start ?? 0;
  for (const token of shown) {
    excerpt += text.slice(at, token.start);
    const word = text.slice(token.start, token.end);
    excerpt += token.found ? MARK_START + word + MARK_END : word;
    at = token.end;
  }
  return excerpt;
}
