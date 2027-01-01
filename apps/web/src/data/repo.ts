import type {
  AiAction,
  AiActionDraft,
  Automation,
  AutomationDraft,
  BuiltinAutomation,
  BuiltinAction,
  DocNode,
  AddedFileKind,
  AiProposal,
  AiSettings,
  AiUsageToday,
  Capture,
  DayNotePatch,
  DaysData,
  EntryType,
  NewCaptureFile,
  ExerciseKind,
  ItemCorrection,
  ExportTable,
  ExportTables,
  ExtractStatus,
  FieldDef,
  GoalFields,
  GithubAccount,
  GithubPreview,
  NewTrainingItem,
  ImportMode,
  LinkPreview,
  PathSkill,
  PlaylistImport,
  VideoImport,
  PreviewKind,
  SaidMove,
  SkillLevel,
  SourcePathApplied,
  ProposalEdit,
  Space,
  TranscriptKind,
  TranscriptSegment,
  TrainingCitation,
  TrainingDifficulty,
  TrainingResult,
  TierPlacement,
  View,
  ViewConfig,
  ViewLayout,
  Widget,
  YoutubePlaylist,
  YoutubePreview,
} from '@damdipedia/shared';
import { readSkillLevel, trainingCitationSchema } from '@damdipedia/shared';

/**
 * Everything the screens read and write. Two implementations: Supabase for the app, and an
 * in-memory one for the screen tests. The same contract tests run against both.
 */
/** An action as saved: which one, and what the user set. */
export interface SavedAction {
  id: string | null;
  builtin: BuiltinAction | null;
  draft: AiActionDraft;
}

/** A rule as saved: which one, and what the user set. */
export interface SavedAutomation {
  id: string | null;
  builtin: BuiltinAutomation | null;
  draft: AutomationDraft;
}

export interface Repo {
  listSpaces(): Promise<Space[]>;
  /** With the goals it takes in (spec 6.2), which stay in their other spaces too. */
  createSpace(input: SpaceInput, goalIds?: string[]): Promise<Space>;
  updateSpace(id: string, patch: SpacePatch): Promise<Space>;
  /** The view the page of a space opens on (plan, line 56); null for « Toutes les fiches ». */
  setDefaultView(spaceId: string, viewId: string | null): Promise<Space>;
  /** Fails with `space_not_empty` if an entry, even in the trash, has no other space. */
  deleteSpace(id: string): Promise<void>;
  /**
   * Guided creation (spec 6.2): the space, its new types, and the existing types it proposes too,
   * all or nothing.
   */
  createSpaceWithTypes(input: NewSpaceWithTypes): Promise<Space>;

  /** All the account's types, system types included. */
  listTypes(): Promise<EntryType[]>;
  createType(input: TypeInput): Promise<EntryType>;
  updateType(id: string, patch: Partial<TypeInput>): Promise<EntryType>;
  /** Fails with `type_in_use` while an entry, even in the trash, has this type. */
  deleteType(id: string): Promise<void>;

  /** Which types each space proposes for its new entries. */
  listTypeSpaces(): Promise<TypeSpace[]>;
  setSpaceTypes(spaceId: string, typeIds: string[]): Promise<void>;

  /**
   * Entries of a space, outside the trash, most recently changed first. Entries of a system type
   * (sessions…) have their own screens and are left out.
   */
  listSpaceEntries(spaceId: string): Promise<SpaceEntry[]>;
  getEntry(id: string): Promise<EntryDetail | null>;
  /** Also proposes the type in the entry's spaces. Returns the new entry's id. */
  createEntry(input: NewEntry): Promise<string>;
  /**
   * Returns the entry's fields as stored: the automations of its type (spec 8.11) may have changed
   * some after the patch.
   */
  updateEntry(id: string, patch: EntryPatch): Promise<Record<string, unknown>>;
  setEntrySpaces(id: string, spaceIds: string[]): Promise<void>;
  trashEntry(id: string): Promise<void>;
  /** Entries in the trash, the latest put there first. They go for good TRASH_DAYS later. */
  listTrash(): Promise<TrashedEntry[]>;
  /** Takes an entry out of the trash, as it was. */
  restoreEntry(id: string): Promise<void>;
  /** Deletes an entry of the trash for good, with its history and its links. */
  deleteEntryForever(id: string): Promise<void>;
  /**
   * The history of an entry (spec 12): the states it had, the latest first. A state is kept before
   * a change made after a pause of VERSION_PAUSE_MS, before each change by the AI, a restore or an
   * undo, and before the first change by hand after those.
   */
  listVersions(entryId: string): Promise<EntryVersion[]>;
  /** Puts an entry back as a version holds it; the state it had joins the history. */
  restoreVersion(versionId: string): Promise<void>;
  /**
   * Applies the changes made to an entry on a device and sent after (step 13), from the state it
   * had when they began: each field changed here takes its value, the others keep theirs; the title
   * and the text changed here replace those of the base. When something they replace changed
   * elsewhere meanwhile (`conflict`), that state is kept in the history first; a field a rule of
   * its type changed is no conflict. Applied to an entry in the trash too. `at`: when they were
   * made, which the calendar follows; now without it, or when the clock of the device is wrong.
   */
  applyKeptEdit(
    id: string,
    base: EntryBase,
    patch: EntryPatch,
    at?: string,
  ): Promise<KeptEditResult>;
  /**
   * Applies what was checked and placed on a device and sent after (step 13), all or nothing: things
   * to know checked or not, each dated from when it was, and entries put in tier lists or taken
   * out. What no longer exists is passed over; a thing to know checked elsewhere since then stays
   * checked.
   */
  applyKeptChanges(changes: { checks: ItemCheck[]; places: TierPlace[] }): Promise<void>;

  /**
   * Captures waiting in "À ranger" (spec 6.1), most recent first: not filed yet (`new`), or filed
   * by the AI with proposals still to review (`proposed`).
   */
  listPendingCaptures(): Promise<Capture[]>;
  /**
   * Saves what the user typed before anything else: it is never lost. With an `id` chosen by the
   * app (a capture kept offline), creating it again returns the one already there. `files`: the
   * rows of the photos and files joined to it (step 12), their contents sent after
   * (storeCaptureFile). A capture tells something: a text, or at least one file.
   */
  createCapture(text: string, id?: string, files?: readonly NewCaptureFile[]): Promise<Capture>;
  /**
   * Changes the text of a capture not filed yet, and joins more files to it. Fails with
   * `not_found` once it is filed.
   */
  updateCaptureText(id: string, text: string, files?: readonly NewCaptureFile[]): Promise<Capture>;
  /**
   * Sends the content of a file joined to a capture, whose row exists: sent again, it is kept as
   * it was. A PDF or a text file then waits for its text, like a file of an entry.
   */
  storeCaptureFile(file: NewCaptureFile, content: Blob): Promise<void>;
  /**
   * The files joined to these captures, the first joined first: still with them, or with their
   * session once filed. Those whose content was not sent are left out.
   */
  listCaptureFiles(captureIds: readonly string[]): Promise<CaptureFile[]>;
  /** Takes a capture not filed yet out of "À ranger". Its text is kept; its files go. */
  discardCapture(id: string): Promise<void>;
  /**
   * Files a capture by hand: it becomes a session of the space, on the given day, with the text
   * as content. Fails with `capture_filed` if it is already filed. Returns the session's id.
   */
  fileCaptureAsSession(id: string, input: FileCaptureInput): Promise<string>;
  /**
   * Undoes the filing, by hand or by the AI: what the accepted proposals did is undone, the
   * proposals and the session go, and the capture waits in "À ranger" again.
   */
  unfileCapture(id: string): Promise<void>;
  /** Sessions outside the trash, the most recent day first. */
  listSessions(): Promise<SessionSummary[]>;
  /**
   * What the days of a period hold (step 14), both ends included, a year or so at most: `readDays`
   * (packages/shared) puts it day by day. Without `texts`, for a year, the sessions come without
   * their text nor their picture.
   */
  readDays(from: string, to: string, options?: { texts?: boolean }): Promise<DaysData>;
  /** The mark and the words of a day: only what `patch` holds changes. */
  saveDayNote(day: string, patch: DayNotePatch): Promise<void>;

  /** What the AI proposed for a capture (spec 8.5), in its order. */
  listProposals(captureId: string): Promise<AiProposal[]>;
  /**
   * Applies the accepted proposals, with the changes made on the review screen, and refuses the
   * others, in one go (spec 6.1). Fails with `capture_filed` once decided.
   */
  decideProposals(
    captureId: string,
    accepted: string[],
    edits: Record<string, ProposalEdit>,
  ): Promise<void>;
  /** Undoes what the accepted proposals did: they all wait again, and so does the capture. */
  undoDecisions(captureId: string): Promise<void>;

  /** The free notes of the AI profile (spec 8.7). */
  getAiProfileNotes(): Promise<string>;
  saveAiProfileNotes(notes: string): Promise<void>;
  /** The validation policy and the other AI settings (spec 8.4). */
  getAiSettings(): Promise<AiSettings>;
  /** Changes the parts given, and only them. */
  saveAiSettings(patch: Partial<AiSettings>): Promise<void>;
  /** Calls to the AI since the free quotas started again, per feature. */
  getAiUsageToday(): Promise<AiUsageToday>;
  /** What the user said about the next step (spec 6.7): turned off, ideas set aside. */
  getNextStepSettings(): Promise<NextStepSettings>;
  saveNextStepSettings(settings: NextStepSettings): Promise<void>;
  /** The given proposals, in their order (an entry's, after Étoffer or a rewrite). */
  listProposalsById(ids: string[]): Promise<AiProposal[]>;
  /** What the AI proposed for an entry and still waits, in its order. */
  listEntryProposals(entryId: string): Promise<AiProposal[]>;
  /**
   * Applies the accepted proposals about an entry and refuses the others. Fails with
   * `proposal_decided` if one is no longer waiting, `entry_changed` if a rewrite no longer fits.
   */
  decideEntryProposals(
    ids: string[],
    accepted: string[],
    edits: Record<string, ProposalEdit>,
  ): Promise<void>;
  /** Undoes what the given proposals about an entry did: they all wait again. */
  undoEntryProposals(ids: string[]): Promise<void>;
  /** The links of an entry, both ways, oldest first. Entries in the trash are left out. */
  listEntryLinks(entryId: string): Promise<EntryLink[]>;
  removeLink(relationId: string): Promise<void>;
  /**
   * Entries whose title contains the words typed (accents and case aside), those starting with
   * them first, then the latest changed; with nothing typed, the latest changed. Entries in the
   * trash and system entries (sessions...) are left out.
   */
  findEntries(
    query: string,
    options?: { exclude?: string; typeId?: string; limit?: number },
  ): Promise<EntrySummary[]>;
  /**
   * Links two entries by hand and returns the link: the existing one when they already are.
   * Refused with `link_loop` when it would close a loop, or link an entry to itself.
   */
  linkEntries(fromId: string, toId: string, kind: LinkKind): Promise<string>;
  /** The current title of the given entries, for the @ mentions of a content. */
  getEntryTitles(ids: string[]): Promise<EntryTitle[]>;
  /**
   * Full-text search (spec 10.5): entries and sessions whose title, text fields or content hold
   * every word typed, a word being typed included, best first. Entries in the trash are left out.
   */
  searchAll(query: string, options?: SearchOptions): Promise<SearchResult[]>;

  /** The saved views of a space (spec 3), in their order. */
  listViews(spaceId: string): Promise<View[]>;
  /** Adds a view after the others of its space. */
  createView(input: NewView): Promise<View>;
  /** Renames a view or changes its settings; the type and the layout stay. */
  updateView(id: string, patch: ViewPatch): Promise<View>;
  deleteView(id: string): Promise<void>;
  /** Where the entries sit in a tier list (step 6), the best rank first in each tier. */
  listPlacements(viewId: string): Promise<TierPlacement[]>;

  /**
   * The widgets of a dashboard (spec 7): the account's (null) or a space's; null while it was never
   * changed, and the app shows its usual one.
   */
  getDashboard(spaceId: string | null): Promise<Widget[] | null>;
  saveDashboard(spaceId: string | null, widgets: Widget[]): Promise<void>;

  /**
   * The AI actions as stored (spec 8.11): the user's, and those of the app once changed or hidden.
   * `shownActions` adds the app's own never changed.
   */
  listActions(): Promise<AiAction[]>;
  /** Saves an action: a new one (id null), a stored one, or one of the app's, by its key. */
  saveAction(input: SavedAction): Promise<AiAction>;
  /** Deletes an action of the user; hides one of the app's. */
  removeAction(action: AiAction): Promise<void>;

  /**
   * The automations as stored (spec 8.11): the user's, and those of the app once changed or
   * hidden. `shownAutomations` adds the app's own never changed.
   */
  listAutomations(): Promise<Automation[]>;
  /** Saves a rule: a new one (id null), a stored one, or one of the app's, by its key. */
  saveAutomation(input: SavedAutomation): Promise<Automation>;
  /** Deletes a rule of the user; hides one of the app's. */
  removeAutomation(rule: Automation): Promise<void>;

  /** The files of an entry (spec 8.8), the first added first. */
  listEntryFiles(entryId: string): Promise<EntryFile[]>;
  /**
   * Adds a file to an entry: its row first, then its content, so that stored content always has
   * its row. A PDF or a text file then waits for its text (`pending`). Fails with `file_refused`
   * for a kind the app does not take (see addedFileType) or a file over MAX_FILE_BYTES.
   */
  addFile(entryId: string, file: File): Promise<EntryFile>;
  /** The content of a file, to read its text or to export it. */
  readFile(file: Pick<EntryFile, 'path'>): Promise<Blob>;
  /** Saves the text of each page of a file, replacing what was saved, and marks it `done`. */
  saveFilePages(fileId: string, pages: string[]): Promise<void>;
  /** The text of a file could not be read. */
  markFileFailed(fileId: string): Promise<void>;
  /** Deletes a file, its pages and its stored content. */
  deleteFile(fileId: string): Promise<void>;
  /** A link to open the file, or to download it under its name; valid for an hour at least. */
  fileUrl(
    file: Pick<EntryFile, 'id' | 'name' | 'path'>,
    options?: { download?: boolean },
  ): Promise<string>;
  /**
   * The first picture added to each of these entries, when it has one: links valid for an hour at
   * least.
   */
  entryPictures(entryIds: string[]): Promise<Record<string, string>>;
  /** Links to open these files, by file id: valid for an hour at least. */
  fileUrls(fileIds: readonly string[]): Promise<Record<string, string>>;
  /**
   * Deletes the stored content of the files that went, with their entry or alone (the base cannot:
   * see public.storage_cleanup). Returns how many.
   */
  cleanUpFiles(): Promise<number>;
  /**
   * Moves the files still kept in Supabase Storage to R2 (lot added on 2026-12-29), a few at a
   * time, when the app opens. Returns how many moved.
   */
  moveFiles(): Promise<number>;

  /** The transcripts of an entry's recordings (spec 8.8), oldest first. */
  listTranscripts(entryId: string): Promise<Transcript[]>;
  /** What a transcript says, segment by segment, in order. */
  transcriptLines(transcriptId: string): Promise<TranscriptSegment[]>;
  /** A transcript begins, before its first chunk: it keeps what each chunk gives. */
  startTranscript(input: NewTranscript): Promise<Transcript>;
  /**
   * The segments of a chunk, from `fromS` (the segments kept from there are replaced: a chunk sent
   * again is not written twice). `last` marks the transcript done.
   */
  saveTranscriptPart(transcriptId: string, part: TranscriptPart): Promise<void>;
  /**
   * The whole of a transcript, made again: its lines are replaced at once, and the things to know
   * and the exercises that lead to a moment of it follow their sentence (`moves`, of followLines).
   */
  replaceTranscript(transcriptId: string, transcript: TranscriptAgain): Promise<void>;
  deleteTranscript(transcriptId: string): Promise<void>;

  /**
   * Every skill outside the trash (spec 6.4), the first created first, with its things to know
   * checked and in all, and its evidence.
   */
  listSkills(): Promise<SkillSummary[]>;
  /** A new skill in a space, not started. Returns its id. */
  createSkill(input: NewSkill): Promise<string>;
  /** The things to know of a skill, in their order. */
  listSkillItems(skillId: string): Promise<SkillItem[]>;
  /**
   * The things to know not checked yet, of every skill (trashed ones too: the list of skills
   * leaves them out), by skill and in their order. The next step picks among them (spec 6.7).
   */
  listOpenSkillItems(): Promise<SkillItem[]>;
  /** Adds a thing to know after the others. */
  addSkillItem(skillId: string, label: string): Promise<SkillItem>;
  /** Renames a thing to know, or checks it: the day it was checked follows. */
  updateSkillItem(id: string, patch: SkillItemPatch): Promise<SkillItem>;
  deleteSkillItem(id: string): Promise<void>;
  /** Puts the things to know of a skill in this order. */
  reorderSkillItems(skillId: string, ids: string[]): Promise<void>;
  /**
   * The links between skills and goals outside the trash (spec 6.4): prerequisites, parts of a
   * skill, goals served. They are made with linkEntries and removed with removeLink.
   */
  listSkillLinks(): Promise<SkillLink[]>;
  /**
   * What proves a skill (spec 6.4), for its timeline: the entries linked to it as evidence, outside
   * the trash, the latest first. Removed with removeLink.
   */
  listSkillEvidence(skillId: string): Promise<SkillEvidence[]>;
  /** Every goal outside the trash (spec 5), the first created first. */
  listGoals(): Promise<GoalSummary[]>;
  /** Adds goals, open, without a date: all of them or none. Returns their ids, in their order. */
  createGoals(input: NewGoals): Promise<string[]>;

  /**
   * Imports a YouTube playlist the Worker read (spec 8.8): a Source for the playlist, a « Leçon
   * vidéo » per video, part of it, in order and not seen. Importing again adds only the new videos
   * and updates the order of the others.
   */
  importPlaylist(spaceId: string, playlist: YoutubePlaylist): Promise<PlaylistImport>;
  /**
   * Imports one video as a « Leçon vidéo » of the space, its description as notes; the lesson of this
   * video already there is kept, and put in the space too.
   */
  importVideo(spaceId: string, video: NewVideoLesson): Promise<VideoImport>;
  /** The first lesson not seen of each playlist outside the trash, for the next step. */
  listNextLessons(): Promise<NextLesson[]>;
  /**
   * Creates the path built from a source that the user kept: new skills in the space, linked to
   * the source, things to know added to existing skills, with their resources; parts and
   * prerequisites, a link that would make a loop left out.
   */
  applySourcePath(
    spaceId: string,
    sourceId: string,
    skills: PathSkill[],
  ): Promise<SourcePathApplied>;

  /**
   * Starts a training (spec 6.6): an entry of the system type, in the space, mentioning what it
   * aims at, with its exercises in order. Returns its id.
   */
  startTraining(input: NewTraining): Promise<string>;
  /** A training with its exercises, in order; null when there is none of that id. */
  getTraining(id: string): Promise<Training | null>;
  /**
   * The answer to an exercise, and how it went, maybe with a file of the training (a screenshot of
   * a challenge done). Without a result, the answer waits for the correction by the AI. Fails with
   * `training_done` once it is finished.
   */
  answerTrainingItem(
    id: string,
    answer: TrainingAnswer,
    result: TrainingResult | null,
    fileId?: string | null,
  ): Promise<void>;
  /**
   * What the AI said of the answers waiting for it (spec 8.10): the result, a feedback, what it
   * read on a photo of the training. Only the exercises still without a result take one. Returns
   * how many were corrected.
   */
  correctTraining(id: string, corrections: ItemCorrection[]): Promise<number>;
  /**
   * Ends a training: the exercises left count as skipped, the score is kept, and a session of the
   * day tells it in the Journal. Fails with `training_done` the second time. Returns the session.
   */
  finishTraining(id: string, input: FinishTrainingInput): Promise<string>;
  /**
   * What the person kept of the review: the session proves these skills, and these things to
   * know, now checked. Once only: fails with `training_done` the second time.
   */
  reviewTraining(id: string, review: TrainingReview): Promise<void>;

  /** What was kept about these links (spec 8.8). */
  listLinkPreviews(kind: PreviewKind, refs: string[]): Promise<LinkPreview[]>;
  /** Keeps what YouTube or GitHub said about a link, replacing what was kept. */
  saveLinkPreview(preview: LinkPreviewInput): Promise<LinkPreview>;
  /**
   * The GitHub account given to DamdiPedia (step 10): its name, and until when its token works.
   * The token itself is only read by the Worker.
   */
  getGithubAccount(): Promise<GithubAccountRow | null>;
  /** Forgets the GitHub token: private repos are no longer read. */
  removeGithubAccount(): Promise<void>;

  /** Every row of the account, table by table, for « Tout exporter » (spec 13). */
  exportTables(): Promise<ExportTables>;
  /**
   * « Importer une sauvegarde »: the rows of a backup come back into the account, in one go. 'add'
   * brings back only the rows the account no longer has, 'replace' deletes the account's rows
   * first. Fails with `other_account` when the backup holds rows of another account. Returns how
   * many rows came back, by table.
   */
  importBackup(mode: ImportMode, tables: ExportTables): Promise<ImportCounts>;
  /**
   * Puts back the stored content of a file the import brought back, at its path: 'exists' when
   * the storage still has it.
   */
  restoreFile(
    path: string,
    content: Blob,
    contentType: string | null,
  ): Promise<'stored' | 'exists'>;
}

/** A skill as the screens list it (spec 6.4). */
export interface SkillSummary {
  id: string;
  title: string;
  /** Its fields as stored; its level is read from them. */
  fields: Record<string, unknown>;
  /** The level the user chose, and their day (YYYY-MM-DD). */
  level: SkillLevel;
  level_set_at: string | null;
  space_ids: string[];
  items_done: number;
  items_total: number;
  /** Entries linked to it as evidence, outside the trash. */
  evidence_count: number;
  /** When it was last worked on: a thing checked, its level chosen, evidence linked. */
  last_worked_at: string | null;
  created_at: string;
  updated_at: string;
}

/** An entry that proves a skill: a session, most often, on its day. */
export interface SkillEvidence {
  relation_id: string;
  entry_id: string;
  title: string;
  /** 'session' for a session; null for an entry of the user's types. */
  system_kind: string | null;
  /** YYYY-MM-DD: a session's date, else the day it was linked. */
  day: string;
  /** What it shows of the skill, or the difficulty noted. */
  note: string | null;
  /** The start of its text: a session has no title. */
  excerpt: string;
  space_ids: string[];
}

/** A link between two skills, or a skill and a goal. */
export interface SkillLink {
  id: string;
  from_id: string;
  to_id: string;
  kind: string;
}

/** The next lesson of an imported playlist (spec 6.7). */
export interface NextLesson {
  playlist_id: string;
  playlist_title: string;
  /** The playlist's spaces. */
  space_ids: string[];
  lesson_id: string;
  lesson_title: string;
  lesson_fields: Record<string, unknown>;
  /** The lessons not seen yet, this one included. */
  remaining: number;
}

/** A goal (spec 5): optional, for a year or a day if wanted, never an alert. */
export interface GoalSummary extends GoalFields {
  id: string;
  title: string;
  /** None for a goal that fits no space. */
  space_ids: string[];
  created_at: string;
}

/** Goals to add, in their order: for a year or not, in a space or in none. */
export interface NewGoals {
  titles: string[];
  year: number | null;
  spaceId: string | null;
}

/** The level of a skill as its fields store it (spec 10.2), and the day it was chosen. */
export function readLevel(
  fields: Record<string, unknown>,
): Pick<SkillSummary, 'level' | 'level_set_at'> {
  const day = fields.level_set_at;
  return {
    level: readSkillLevel(fields),
    level_set_at: typeof day === 'string' && DAY_PATTERN.test(day) ? day : null,
  };
}

export interface NewSkill {
  spaceId: string;
  title: string;
}

/** A thing to know of a skill (spec 5). */
export interface SkillItem {
  id: string;
  skill_id: string;
  label: string;
  position: number;
  done: boolean;
  done_at: string | null;
  /** What proves it (step 3 lot 3). */
  evidence_entry_id: string | null;
  /**
   * What teaches it or makes it practised, in order: lessons, pages of files (a path built from a
   * source). Those in the trash are left out.
   */
  resources: ItemResource[];
  created_at: string;
}

/** A lesson or a page of a file a thing to know points to. */
export interface ItemResource {
  entry_id: string;
  title: string;
  /** A video lesson: seen or not. Null for any other entry. */
  seen: boolean | null;
  file_id: string | null;
  file_name: string | null;
  file_kind: string | null;
  /** The page, or the slide of a PowerPoint. */
  page: number | null;
  /** A moment of a transcript of the entry: the recording, and when the moment starts. */
  transcript_id: string | null;
  transcript_name: string | null;
  start_s: number | null;
}

export interface SkillItemPatch {
  label?: string;
  done?: boolean;
}

/** Rows brought back by an import, by table. */
export type ImportCounts = Partial<Record<ExportTable, number>>;

/** The GitHub account, and when its token was last given. */
export type GithubAccountRow = GithubAccount & { updated_at: string };

export type LinkPreviewInput =
  | { kind: 'youtube'; ref: string; data: YoutubePreview }
  | { kind: 'github_repo'; ref: string; data: GithubPreview };

/** A file of an entry (spec 8.8). */
export interface EntryFile {
  id: string;
  entry_id: string;
  name: string;
  kind: AddedFileKind;
  mime: string | null;
  size_bytes: number | null;
  /** Where it is stored: `<owner id>/<file id>` in the bucket `files`. */
  path: string;
  extract_status: ExtractStatus;
  /** Pages of text saved, once `done`. */
  page_count: number | null;
  created_at: string;
}

/** A file joined to a capture (step 12): with it, or with its session once filed. */
export interface CaptureFile {
  id: string;
  capture_id: string;
  /** The capture's session, once filed. */
  entry_id: string | null;
  name: string;
  kind: AddedFileKind;
  mime: string | null;
  size_bytes: number | null;
  path: string;
  created_at: string;
}

export interface Transcript {
  id: string;
  entry_id: string;
  /** The recording's name, as the person's file is named; a YouTube video's title. */
  name: string;
  source_kind: TranscriptKind;
  /** For a YouTube video: its id; null for a recording of the person's. */
  source_ref: string | null;
  language: string | null;
  duration_s: number;
  /** How far it goes: the whole recording once done. */
  done_s: number;
  status: 'pending' | 'done';
  /** All its times come from a model that tells them right; null when nobody knows. */
  exact_times: boolean | null;
  created_at: string;
}

export interface NewTranscript {
  entryId: string;
  name: string;
  kind: TranscriptKind;
  durationS: number;
  /** For a YouTube video, its id: once per entry. */
  sourceRef?: string | null;
}

export interface TranscriptPart {
  fromS: number;
  segments: TranscriptSegment[];
  doneS: number;
  last: boolean;
  language: string | null;
  /** Its times come from a model that tells them right. */
  exactTimes?: boolean | undefined;
}

export interface TranscriptAgain {
  segments: TranscriptSegment[];
  language: string | null;
  exactTimes: boolean;
  /** Where each line of the old one is said in the new one. */
  moves: SaidMove[];
}

export interface NewView {
  spaceId: string;
  /** The type of the entries shown; null for every type of the space. */
  typeId: string | null;
  name: string;
  layout: ViewLayout;
  config?: ViewConfig;
}

export type NewPlacement = Omit<TierPlacement, 'view_id'>;

export interface ViewPatch {
  name?: string;
  config?: ViewConfig;
}

export interface SearchOptions {
  spaceId?: string;
  typeId?: string;
  limit?: number;
}

/** Around the words found in an excerpt (Unicode private use area: never typed). */
export const MARK_START = '\uE000';
export const MARK_END = '\uE001';

export interface SearchResult {
  entry_id: string;
  type_id: string;
  title: string;
  fields: Record<string, unknown>;
  space_ids: string[];
  /** A piece of the text around the words found, between MARK_START and MARK_END. */
  excerpt: string;
  rank: number;
  updated_at: string;
  /** For a page of a file of the entry: the file and the page; null for the entry itself. */
  file_id: string | null;
  file_name: string | null;
  file_kind: string | null;
  page: number | null;
  /** For a moment of a transcript: the transcript and when it starts; file_name is the recording's. */
  transcript_id: string | null;
  start_s: number | null;
}

/** The links a person makes by hand (spec 5). The system also makes `mentions` and `evidence_for`. */
export const LINK_KINDS = ['part_of', 'prerequisite_of', 'related_to'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export interface EntryTitle {
  id: string;
  title: string;
  type_id: string;
  /** In the trash. */
  deleted: boolean;
}

/** A link of an entry, with what the screen shows of the other end. */
export interface EntryLink {
  relation_id: string;
  kind: string;
  /** True when the entry is the start of the link. */
  outgoing: boolean;
  entry_id: string;
  title: string;
  type_id: string;
  fields: Record<string, unknown>;
  /** The beginning of its text. */
  excerpt: string;
  created_at: string;
}

export interface FileCaptureInput {
  spaceId: string;
  /** The user's day, YYYY-MM-DD. */
  date: string;
}

export interface SessionSummary {
  id: string;
  /** YYYY-MM-DD, or null for a session whose date was cleared. */
  date: string | null;
  duration_min: number | null;
  content_text: string;
  /** What blocked, one line each (field « Difficultés », step 3 lot 3). */
  difficulties: string[];
  space_ids: string[];
  created_at: string;
  /** Its first picture (step 12: a photo joined to what was told), by file id. */
  picture_id: string | null;
}

export interface SpaceInput {
  name: string;
  color: string | null;
  description: string | null;
}

/** An action created with a space: an entry action without a type applies to the space's entries. */
export type NewSpaceAction = Pick<
  AiAction,
  'name' | 'instruction' | 'target' | 'type_id' | 'period_days' | 'knowledge' | 'output'
>;

/** An automation of a new space (step 7, lot 4), on one of its types. */
export type NewSpaceAutomation = AutomationDraft;

export interface NewSpaceWithTypes {
  /** With the formats of training kept (spec 6.6). */
  space: SpaceInput & {
    training_formats?: string[];
    dashboard?: Widget[];
    /** Actions kept (step 7, lot 3): on the space, or on entries of one of its types or all. */
    actions?: NewSpaceAction[];
    /** Automations kept (step 7, lot 4): each on one of its types. */
    automations?: NewSpaceAutomation[];
  };
  /**
   * New types, proposed in the new space, with the ids the app chose: a field of one can link to
   * another, and a view can show it.
   */
  types: Array<TypeInput & { id: string }>;
  /** Existing types to propose in the new space too. System types and unknown ids are left out. */
  typeIds: string[];
  /** Views of the new space, each on one of its types: a new one, or an existing one proposed. */
  views: Array<{ typeId: string; name: string; layout: ViewLayout; config: ViewConfig }>;
  /**
   * Skills of the new space (spec 6.4), in their order, with their things to know. Their ids hold
   * for the creation only: `partOf` names the skill each is part of, `after` those before it.
   */
  skills?: NewSpaceSkill[];
  /** The goals it takes in, written before it. */
  goalIds?: string[];
}

export interface NewSpaceSkill {
  id: string;
  title: string;
  items: string[];
  partOf: string | null;
  after: string[];
}

export interface SpacePatch extends Partial<SpaceInput> {
  archived?: boolean;
  /** The link to the space's Gemini Notebook (spec 8.9): see isNotebookUrl; null to remove it. */
  notebook_url?: string | null;
  /** The formats of exercise the space prefers, in order (spec 6.6): see EXERCISE_KINDS. */
  training_formats?: string[];
}

export interface TypeInput {
  name: string;
  icon: string | null;
  fields: FieldDef[];
  /** The content its new entries start from (spec 10.4); null for none. */
  template?: DocNode | null;
}

export interface TypeSpace {
  type_id: string;
  space_id: string;
}

export interface EntrySummary {
  id: string;
  type_id: string;
  title: string;
  updated_at: string;
}

/** An entry as the views of a space show it (spec 3): with its fields. */
export interface SpaceEntry extends EntrySummary {
  fields: Record<string, unknown>;
  created_at: string;
}

export interface EntryDetail {
  id: string;
  type_id: string;
  title: string;
  fields: Record<string, unknown>;
  content: unknown;
  content_text: string;
  /** The words as typed, for a session filed from a capture by the AI (spec 5). */
  raw_text: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  space_ids: string[];
}

/** How long an entry stays in the trash before it is deleted for good. */
export const TRASH_DAYS = 30;

/** Whole days left before the nightly purge takes an entry put in the trash at `deletedAt`. */
export function trashDaysLeft(deletedAt: string, now: Date = new Date()): number {
  return TRASH_DAYS - Math.floor((now.getTime() - Date.parse(deletedAt)) / 86_400_000);
}

/** Without a change for this long, the next change starts a new version. */
export const VERSION_PAUSE_MS = 10 * 60_000;

export interface TrashedEntry {
  id: string;
  type_id: string;
  title: string;
  fields: Record<string, unknown>;
  content_text: string;
  deleted_at: string;
}

export const VERSION_ACTORS = ['user', 'ai_app', 'ai_mcp', 'import'] as const;
export type VersionActor = (typeof VERSION_ACTORS)[number];

/** What an entry held at a moment of its history. */
export interface VersionSnapshot {
  title: string;
  fields: Record<string, unknown>;
  content: unknown;
  content_text: string;
  raw_text: string | null;
}

export interface EntryVersion {
  id: string;
  /** Who made the change that followed: the person, the AI in the app or through Claude. */
  actor: VersionActor;
  /** What came next: edit, librarian, enrich, rewrite, undo, restore. */
  reason: string | null;
  created_at: string;
  snapshot: VersionSnapshot;
}

/** A stored snapshot, read defensively: its shape is not checked by the database. */
export function readSnapshot(raw: unknown): VersionSnapshot {
  const value = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const fields = value.fields;
  return {
    title: typeof value.title === 'string' ? value.title : '',
    fields:
      typeof fields === 'object' && fields !== null && !Array.isArray(fields)
        ? (fields as Record<string, unknown>)
        : {},
    content: value.content ?? null,
    content_text: typeof value.content_text === 'string' ? value.content_text : '',
    raw_text: typeof value.raw_text === 'string' ? value.raw_text : null,
  };
}

export function readActor(raw: string): VersionActor {
  return (VERSION_ACTORS as readonly string[]).includes(raw) ? (raw as VersionActor) : 'user';
}

/** A training to start (spec 6.6), with its exercises. */
export interface NewTraining {
  spaceId: string;
  title: string;
  format: ExerciseKind;
  /** 'local' when the app made it without the AI. */
  generator: 'ai' | 'local';
  knowledge: 'base' | 'base_general';
  /** As asked, when the AI wrote it. */
  difficulty?: TrainingDifficulty;
  /** What it aims at: skills, entries. */
  targetIds: string[];
  items: NewTrainingItem[];
}

/**
 * An answer: what was typed (or the note of a challenge), the choice of a question (from 0), the
 * link given with a challenge; `paper` when written on paper, to send in a photo, and what the AI
 * read on it.
 */
export interface TrainingAnswer {
  text: string;
  choice?: number;
  link?: string;
  paper?: boolean;
  read?: string;
}

export interface FinishTrainingInput {
  /** The user's day, YYYY-MM-DD. */
  date: string;
  /** Minutes spent, or null when it is not known (a training taken up again later). */
  durationMin: number | null;
}

export interface TrainingReview {
  skillIds: string[];
  itemIds: string[];
}

export interface TrainingItem {
  id: string;
  position: number;
  kind: ExerciseKind;
  prompt: NewTrainingItem['prompt'];
  expected: NewTrainingItem['expected'];
  /** The things to know aimed at. */
  targets: string[];
  /** The notions of the base it rests on. */
  citations: TrainingCitation[];
  answer: TrainingAnswer | null;
  /** A file of the training given with the answer: the screenshot of a challenge, a photo. */
  answer_file_id: string | null;
  result: TrainingResult | null;
  /** What the AI said of the answer. */
  feedback: string | null;
  answered_at: string | null;
}

export interface Training {
  id: string;
  title: string;
  space_ids: string[];
  format: string | null;
  generator: string | null;
  knowledge: string | null;
  difficulty: string | null;
  status: 'in_progress' | 'done';
  /** In percent, once done. */
  score: number | null;
  /** The session that tells it, once done. */
  session_id: string | null;
  /** The review is kept. */
  reviewed: boolean;
  /** What it aims at. */
  target_ids: string[];
  /** In the trash. */
  deleted: boolean;
  created_at: string;
  items: TrainingItem[];
}

/** A training from its stored rows: what is missing or damaged reads as empty. */
export function readTraining(
  entry: {
    id: string;
    title: string;
    fields: Record<string, unknown>;
    deleted_at: string | null;
    created_at: string;
  },
  spaceIds: string[],
  targetIds: string[],
  items: Array<{
    id: string;
    position: number;
    kind: string;
    prompt: unknown;
    expected: unknown;
    targets: unknown;
    citations?: unknown;
    answer: unknown;
    answer_file_id?: string | null;
    result: string | null;
    feedback?: string | null;
    answered_at: string | null;
  }>,
): Training {
  const { fields } = entry;
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  const object = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    id: entry.id,
    title: entry.title,
    space_ids: spaceIds,
    format: text(fields.format),
    generator: text(fields.generator),
    knowledge: text(fields.knowledge),
    difficulty: text(fields.difficulty),
    status: fields.status === 'done' ? 'done' : 'in_progress',
    score: typeof fields.score === 'number' ? fields.score : null,
    session_id: text(fields.session_id),
    reviewed: fields.reviewed === true,
    target_ids: targetIds,
    deleted: entry.deleted_at !== null,
    created_at: entry.created_at,
    items: [...items]
      .sort((a, b) => a.position - b.position)
      .map((item) => {
        const prompt = object(item.prompt);
        const answer = object(item.answer);
        return {
          id: item.id,
          position: item.position,
          kind: item.kind as ExerciseKind,
          prompt: { ...prompt, text: typeof prompt.text === 'string' ? prompt.text : '' },
          expected: object(item.expected),
          targets: Array.isArray(item.targets)
            ? item.targets.filter((id): id is string => typeof id === 'string')
            : [],
          citations: Array.isArray(item.citations)
            ? item.citations.flatMap((citation) => {
                const parsed = trainingCitationSchema.safeParse(citation);
                return parsed.success ? [parsed.data] : [];
              })
            : [],
          answer:
            typeof answer.text === 'string'
              ? {
                  text: answer.text,
                  ...(typeof answer.choice === 'number' && { choice: answer.choice }),
                  ...(typeof answer.link === 'string' && { link: answer.link }),
                  ...(answer.paper === true && { paper: true }),
                  ...(typeof answer.read === 'string' && { read: answer.read }),
                }
              : null,
          answer_file_id: item.answer_file_id ?? null,
          result: (item.result as TrainingResult | null) ?? null,
          feedback: item.feedback ?? null,
          answered_at: item.answered_at,
        };
      }),
  };
}

/** A video imported alone (lot added to step 4). */
export interface NewVideoLesson {
  video_id: string;
  title: string;
  description?: string;
}

export interface NewEntry {
  typeId: string;
  spaceIds: string[];
  title?: string;
}

export interface EntryPatch {
  title?: string;
  fields?: Record<string, unknown>;
  content?: unknown;
  content_text?: string;
}

/** An entry as a device last read it, before changes made there without a network (step 13). */
export interface EntryBase {
  title: string;
  fields: Record<string, unknown>;
  content: unknown;
}

/** A thing to know checked on a device, or not, and when (step 13). */
export interface ItemCheck {
  id: string;
  done: boolean;
  at: string;
}

/** Where a device put an entry of a tier list: without a tier, it waits again under them. */
export interface TierPlace {
  view_id: string;
  entry_id: string;
  tier: string | null;
  rank: number;
}

export interface KeptEditResult {
  /** Something the changes replace had changed elsewhere: it stays in the history. */
  conflict: boolean;
  /** The fields as the base keeps them, after the rules of the entry's type. */
  fields: Record<string, unknown>;
}

export type RepoErrorCode =
  | 'network'
  | 'not_found'
  | 'needs_a_space'
  | 'space_not_empty'
  | 'type_in_use'
  | 'capture_filed'
  | 'proposal_decided'
  | 'entry_changed'
  | 'link_loop'
  | 'file_refused'
  | 'other_account'
  | 'training_done'
  | 'invalid'
  | 'unknown';

export class RepoError extends Error {
  readonly code: RepoErrorCode;

  constructor(code: RepoErrorCode, message: string = code) {
    super(message);
    this.name = 'RepoError';
    this.code = code;
  }
}

export function repoErrorCode(error: unknown): RepoErrorCode {
  return error instanceof RepoError ? error.code : 'unknown';
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** A session as the journal lists it, from its stored fields (spec 10.2: date, duration_min). */
export function sessionSummary(row: {
  id: string;
  fields: Record<string, unknown>;
  content_text: string;
  space_ids: string[];
  created_at: string;
  picture_id?: string | null;
}): SessionSummary {
  const { date, duration_min, difficulties } = row.fields;
  return {
    id: row.id,
    date: typeof date === 'string' && DAY_PATTERN.test(date) ? date : null,
    duration_min:
      typeof duration_min === 'number' && Number.isFinite(duration_min) ? duration_min : null,
    content_text: row.content_text,
    difficulties:
      typeof difficulties === 'string'
        ? difficulties
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line !== '')
        : [],
    space_ids: row.space_ids,
    created_at: row.created_at,
    picture_id: row.picture_id ?? null,
  };
}

/** The most recent day first; within a day, the session told last first. */
export function bySessionDate(a: SessionSummary, b: SessionSummary): number {
  return (b.date ?? '').localeCompare(a.date ?? '') || b.created_at.localeCompare(a.created_at);
}

/**
 * What the user said about the next step (spec 6.7), as kept in user_settings.ui.next_step:
 * - off: the ideas are not shown, on « Aujourd'hui » nor in the panels;
 * - snoozed: ideas put aside with « Pas maintenant », by key, on their day (YYYY-MM-DD): hidden
 *   that day only;
 * - done: difficulties set aside with « C'est réglé », by key, on their day.
 */
export interface NextStepSettings {
  off: boolean;
  snoozed: Record<string, string>;
  done: Record<string, string>;
}

function daysByKey(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === 'string' && DAY_PATTERN.test(entry[1]),
    ),
  );
}

/** Reads user_settings.ui.next_step: what is missing or damaged reads as the default. */
export function readNextStepSettings(ui: unknown): NextStepSettings {
  const stored =
    typeof ui === 'object' && ui !== null && !Array.isArray(ui)
      ? (ui as Record<string, unknown>).next_step
      : undefined;
  const value =
    typeof stored === 'object' && stored !== null && !Array.isArray(stored)
      ? (stored as Record<string, unknown>)
      : {};
  return {
    off: value.off === true,
    snoozed: daysByKey(value.snoozed),
    done: daysByKey(value.done),
  };
}
