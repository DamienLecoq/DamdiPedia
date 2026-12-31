import type {
  AiSettings,
  CoachPathStep,
  DayNotePatch,
  DaysData,
  LinkPreview,
  MemoryEvent,
  MemoryMode,
  MemorySource,
  PathSkill,
  PreviewKind,
  SkillLevel,
  TierPlacement,
  View,
  Widget,
  ProposalEdit,
  SetupProposalRequest,
  SetupQuestionsRequest,
  SourcePathRequest,
  TrainingGenerateRequest,
  TrainingResult,
  YoutubePlaylist,
  NewCaptureFile,
} from '@damdipedia/shared';
import {
  docToText,
  LESSON_FIELDS,
  shownActions,
  shownAutomations,
  type AiAction,
  type Automation,
} from '@damdipedia/shared';
import {
  keepPreviousData,
  useMutation,
  useMutationState,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { extractPages } from '../files/extract';
import type { MemoryActionTarget } from '../lib/api';
import { dropFileContent, readFileContent } from '../lib/kept-files';
import { appendBlocks, orderAfterPath, pathToBlocks, type SavedPath } from '../skills/coach-path';
import { useServices } from '../services';
import {
  repoErrorCode,
  RepoError,
  type EntryFile,
  type FileCaptureInput,
  type FinishTrainingInput,
  type LinkPreviewInput,
  type LinkKind,
  type NewEntry,
  type NewPlacement,
  type NewSkill,
  type NewSpaceWithTypes,
  type SavedAction,
  type SavedAutomation,
  type NewTraining,
  type NewVideoLesson,
  type NewView,
  type NextLesson,
  type NextStepSettings,
  type Repo,
  type SearchOptions,
  type SkillItem,
  type SkillItemPatch,
  type SpaceInput,
  type SpaceEntry,
  type SpacePatch,
  type Training,
  type TrainingAnswer,
  type TrainingReview,
  type Transcript,
  type TypeInput,
  type ViewPatch,
} from './repo';

export const queryKeys = {
  spaces: ['spaces'] as const,
  types: ['types'] as const,
  typeSpaces: ['type-spaces'] as const,
  allSpaceEntries: ['space-entries'] as const,
  spaceEntries: (spaceId: string) => ['space-entries', spaceId] as const,
  entry: (id: string) => ['entry', id] as const,
  pendingCaptures: ['captures', 'pending'] as const,
  allCaptureFiles: ['capture-files'] as const,
  captureFiles: (captureIds: readonly string[]) => ['capture-files', ...captureIds] as const,
  sessions: ['sessions'] as const,
  allDays: ['days'] as const,
  days: (from: string, to: string, texts: boolean) => ['days', from, to, texts] as const,
  proposals: (captureId: string) => ['proposals', captureId] as const,
  aiProfile: ['ai-profile'] as const,
  aiSettings: ['ai-settings'] as const,
  aiUsage: ['ai-usage'] as const,
  allEntryLinks: ['entry-links'] as const,
  entryLinks: (entryId: string) => ['entry-links', entryId] as const,
  allEntryProposals: ['entry-proposals'] as const,
  entryProposals: (entryId: string) => ['entry-proposals', 'pending', entryId] as const,
  proposalsById: (ids: readonly string[]) => ['entry-proposals', 'ids', ...ids] as const,
  allFoundEntries: ['find-entries'] as const,
  foundEntries: (query: string, exclude: string, typeId: string) =>
    ['find-entries', query, exclude, typeId] as const,
  allEntryTitles: ['entry-titles'] as const,
  allSearch: ['search'] as const,
  search: (query: string, options: SearchOptions) =>
    ['search', query, options.spaceId ?? '', options.typeId ?? '', options.limit ?? 0] as const,
  searchMeaning: (query: string, options: SearchOptions) =>
    ['search-meaning', query, options.spaceId ?? '', options.typeId ?? ''] as const,
  entryTitles: (ids: readonly string[]) => ['entry-titles', ...ids] as const,
  trash: ['trash'] as const,
  versions: (entryId: string) => ['versions', entryId] as const,
  allViews: ['views'] as const,
  views: (spaceId: string) => ['views', spaceId] as const,
  /** null: the account's dashboard. */
  dashboard: (spaceId: string | null) => ['dashboard', spaceId ?? ''] as const,
  actions: ['actions'] as const,
  automations: ['automations'] as const,
  placements: (viewId: string) => ['placements', viewId] as const,
  allEntryFiles: ['entry-files'] as const,
  entryFiles: (entryId: string) => ['entry-files', entryId] as const,
  allFileUrls: ['file-urls'] as const,
  fileUrls: (entryId: string, ids: readonly string[]) => ['file-urls', entryId, ...ids] as const,
  fileLinks: (ids: readonly string[]) => ['file-urls', 'links', ...ids] as const,
  allTranscripts: ['transcripts'] as const,
  transcripts: (entryId: string) => ['transcripts', entryId] as const,
  transcriptLines: (transcriptId: string) => ['transcript-lines', transcriptId] as const,
  allPictures: ['entry-pictures'] as const,
  pictures: (entryIds: readonly string[]) => ['entry-pictures', ...entryIds] as const,
  skills: ['skills'] as const,
  skillItems: (skillId: string) => ['skill-items', skillId] as const,
  skillLinks: ['skill-links'] as const,
  skillEvidence: (skillId: string) => ['skill-evidence', skillId] as const,
  allSkillEvidence: ['skill-evidence'] as const,
  allSkillItems: ['skill-items'] as const,
  /** Under allSkillItems: refreshed with every list of things to know. */
  openSkillItems: ['skill-items', 'open'] as const,
  nextStep: ['next-step'] as const,
  goals: ['goals'] as const,
  nextLessons: ['next-lessons'] as const,
  training: (id: string) => ['training', id] as const,
  linkPreviews: (kind: PreviewKind, refs: readonly string[]) =>
    ['link-previews', kind, ...refs] as const,
  githubAccount: ['github-account'] as const,
};

/** Signed links last an hour: they are asked again a little before. */
const FILE_URL_STALE_MS = 50 * 60_000;

/**
 * A session, a training or a thing to know worked on entries: the automations of their types
 * (spec 8.11) may have changed their fields; the screens that show them read them again.
 */
export function refreshAutomated(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ['entry'] }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSpaceEntries }),
    queryClient.invalidateQueries({ queryKey: queryKeys.skills }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allDays }),
  ]);
}

/** An entry came back, went for good or changed back: every list that shows entries follows. */
function refreshEntryLists(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.trash }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSpaceEntries }),
    queryClient.invalidateQueries({ queryKey: queryKeys.sessions }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allDays }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allEntryLinks }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allFoundEntries }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allEntryTitles }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSearch }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allPictures }),
    queryClient.invalidateQueries({ queryKey: queryKeys.skills }),
    queryClient.invalidateQueries({ queryKey: queryKeys.skillLinks }),
    queryClient.invalidateQueries({ queryKey: queryKeys.goals }),
    queryClient.invalidateQueries({ queryKey: queryKeys.nextLessons }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSkillItems }),
  ]);
}

export function useSpaces() {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.spaces, queryFn: () => repo.listSpaces() });
}

export function useTypes() {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.types, queryFn: () => repo.listTypes() });
}

export function useTypeSpaces() {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.typeSpaces, queryFn: () => repo.listTypeSpaces() });
}

export function useSpaceEntries(spaceId: string, enabled = true) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.spaceEntries(spaceId),
    queryFn: () => repo.listSpaceEntries(spaceId),
    enabled,
  });
}

export function useEntry(id: string, enabled = true) {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.entry(id), queryFn: () => repo.getEntry(id), enabled });
}

export function useCreateSpace() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SpaceInput) => repo.createSpace(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.spaces }),
  });
}

/** Guided creation: the space and its types appear together. */
export function useCreateSpaceWithTypes() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewSpaceWithTypes) => repo.createSpaceWithTypes(input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.spaces }),
        queryClient.invalidateQueries({ queryKey: queryKeys.types }),
        queryClient.invalidateQueries({ queryKey: queryKeys.typeSpaces }),
        queryClient.invalidateQueries({ queryKey: queryKeys.skills }),
        queryClient.invalidateQueries({ queryKey: queryKeys.skillLinks }),
        queryClient.invalidateQueries({ queryKey: queryKeys.actions }),
        queryClient.invalidateQueries({ queryKey: queryKeys.automations }),
      ]),
  });
}

export function useUpdateSpace() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: SpacePatch }) => repo.updateSpace(id, patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.spaces }),
  });
}

/** The view the page of a space opens on (plan, line 56); null for « Toutes les fiches ». */
export function useSetDefaultView() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ spaceId, viewId }: { spaceId: string; viewId: string | null }) =>
      repo.setDefaultView(spaceId, viewId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.spaces }),
  });
}

export function useDeleteSpace() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => repo.deleteSpace(id),
    // Not awaited: the screen leaves the deleted space without waiting for the lists.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.spaces });
      void queryClient.invalidateQueries({ queryKey: queryKeys.typeSpaces });
      void queryClient.invalidateQueries({ queryKey: ['entry'] });
    },
  });
}

export function useCreateType() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: TypeInput) => repo.createType(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.types }),
  });
}

export function useUpdateType() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<TypeInput> }) =>
      repo.updateType(id, patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.types }),
  });
}

export function useDeleteType() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => repo.deleteType(id),
    // Not awaited: the screen leaves the deleted type without waiting for the lists.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.types });
      void queryClient.invalidateQueries({ queryKey: queryKeys.typeSpaces });
      // Its views, its actions and its automations went with it.
      void queryClient.invalidateQueries({ queryKey: queryKeys.allViews });
      void queryClient.invalidateQueries({ queryKey: queryKeys.actions });
      void queryClient.invalidateQueries({ queryKey: queryKeys.automations });
    },
  });
}

export function useSetSpaceTypes() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ spaceId, typeIds }: { spaceId: string; typeIds: string[] }) =>
      repo.setSpaceTypes(spaceId, typeIds),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.typeSpaces }),
  });
}

export function useCreateEntry() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewEntry) => repo.createEntry(input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.allSpaceEntries }),
        queryClient.invalidateQueries({ queryKey: queryKeys.typeSpaces }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allFoundEntries }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allSearch }),
      ]),
  });
}

export function useSetEntrySpaces(entryId: string) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (spaceIds: string[]) => repo.setEntrySpaces(entryId, spaceIds),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.entry(entryId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allSpaceEntries }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allSearch }),
        queryClient.invalidateQueries({ queryKey: queryKeys.skills }),
        queryClient.invalidateQueries({ queryKey: queryKeys.goals }),
      ]),
  });
}

export function useTrashEntry() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => repo.trashEntry(id),
    // Not awaited: the screen leaves the entry without waiting for the lists.
    onSuccess: (_result, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.entry(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allSpaceEntries });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allEntryLinks });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allFoundEntries });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allEntryTitles });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allSearch });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allDays });
      void queryClient.invalidateQueries({ queryKey: queryKeys.trash });
      void queryClient.invalidateQueries({ queryKey: queryKeys.skills });
      void queryClient.invalidateQueries({ queryKey: queryKeys.skillLinks });
      void queryClient.invalidateQueries({ queryKey: queryKeys.goals });
    },
  });
}

export function useTrash() {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.trash, queryFn: () => repo.listTrash(), staleTime: 0 });
}

export function useRestoreEntry() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => repo.restoreEntry(id),
    onSuccess: (_result, id) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.entry(id) }),
        refreshEntryLists(queryClient),
      ]),
  });
}

export function useDeleteEntryForever() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => repo.deleteEntryForever(id),
    onSuccess: (_result, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.entry(id) });
      queryClient.removeQueries({ queryKey: queryKeys.versions(id) });
      return refreshEntryLists(queryClient);
    },
  });
}

/** The history of an entry, read afresh each time it is opened. */
export function useVersions(entryId: string, enabled = true) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.versions(entryId),
    queryFn: () => repo.listVersions(entryId),
    enabled,
    staleTime: 0,
  });
}

export function useRestoreVersion(entryId: string) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (versionId: string) => repo.restoreVersion(versionId),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.versions(entryId) }),
        refreshEntryLists(queryClient),
      ]),
  });
}

export function usePendingCaptures() {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.pendingCaptures,
    queryFn: () => repo.listPendingCaptures(),
  });
}

export function useSessions() {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.sessions, queryFn: () => repo.listSessions() });
}

/**
 * What the days of a period held (step 14). Read again each time the calendar opens: anything done
 * in the app, or by Claude, may have changed a day.
 */
export function useDays(from: string, to: string, texts: boolean) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.days(from, to, texts),
    queryFn: () => repo.readDays(from, to, { texts }),
    staleTime: 0,
  });
}

/** The screens follow the mark and the words of a day once saved. */
export async function followDayNote(
  queryClient: ReturnType<typeof useQueryClient>,
  day: string,
  patch: DayNotePatch,
): Promise<void> {
  const filter = { queryKey: queryKeys.allDays };
  // What is being read may have been read before this change: read again after it.
  const reading = queryClient.isFetching(filter) > 0;
  if (reading) await queryClient.cancelQueries(filter);
  for (const [key, data] of queryClient.getQueriesData<DaysData>(filter)) {
    const [, from, to] = key as ReturnType<typeof queryKeys.days>;
    if (!data || day < from || day > to) continue;
    const old = data.notes.find((note) => note.day === day);
    const next = { day, rating: null, note: '', ...old, ...patch };
    const others = data.notes.filter((note) => note.day !== day);
    queryClient.setQueryData<DaysData>(key, { ...data, notes: [...others, next] });
  }
  if (reading) void queryClient.invalidateQueries(filter);
}

/**
 * Saves a text and the rows of the files joined to it: the capture `id` changed while it is not
 * filed, a new capture otherwise (it was filed or discarded meanwhile, from another screen), with
 * the id `newId` when the app chose it.
 */
export async function saveCapture(
  repo: Repo,
  id: string | null,
  text: string,
  newId?: string,
  files: readonly NewCaptureFile[] = [],
) {
  if (id) {
    try {
      return await repo.updateCaptureText(id, text, files);
    } catch (error) {
      if (repoErrorCode(error) !== 'not_found') throw error;
    }
  }
  return repo.createCapture(text, newId, files);
}

/** What is told, with the files joined to it: their contents are kept on this device till sent. */
export interface CaptureToSend {
  id: string | null;
  text: string;
  newId?: string;
  files?: readonly NewCaptureFile[];
}

/**
 * Sends what was told (step 12): the capture with the rows of its files, then each content. Sent
 * again (a network lost on the way), nothing is doubled. A content this device lost is left out;
 * the text of a PDF or a text file is read meanwhile, for the search.
 */
export async function sendCapture(repo: Repo, { id, text, newId, files = [] }: CaptureToSend) {
  const capture = await saveCapture(repo, id, text, newId, files);
  for (const file of files) {
    const content = await readFileContent(file.id);
    if (!content) continue;
    await repo.storeCaptureFile(file, content);
    if (file.kind !== 'image') void readCaptureFileText(repo, file, content);
  }
  await Promise.all(files.map((file) => dropFileContent(file.id)));
  return capture;
}

async function readCaptureFileText(repo: Repo, file: NewCaptureFile, content: Blob) {
  try {
    await repo.saveFilePages(file.id, await extractPages(content, file.kind));
  } catch {
    // Its session shows it unread, with « Lire à nouveau ».
    await repo.markFileFailed(file.id).catch(() => undefined);
  }
}

export function useSaveCapture() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CaptureToSend) => sendCapture(repo, input),
    // Saved, its files on the way: it waits in "À ranger" even when one of them failed.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.pendingCaptures }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allCaptureFiles }),
      ]),
  });
}

/** The files joined to these captures (step 12), those of each in the order they were joined. */
export function useCaptureFiles(captureIds: readonly string[]) {
  const { repo } = useServices();
  const sorted = [...captureIds].sort();
  return useQuery({
    queryKey: queryKeys.captureFiles(sorted),
    queryFn: () => repo.listCaptureFiles(sorted),
    enabled: sorted.length > 0,
  });
}

export function useDiscardCapture() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => repo.discardCapture(id),
    // Its files went with it.
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.pendingCaptures }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allCaptureFiles }),
      ]),
  });
}

function refreshCaptures(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.pendingCaptures }),
    queryClient.invalidateQueries({ queryKey: queryKeys.sessions }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allDays }),
  ]);
}

/**
 * After proposals are applied or undone: entries may have been created, changed or removed, fields
 * added to types, links made.
 */
function refreshAfterProposals(queryClient: ReturnType<typeof useQueryClient>, captureId: string) {
  return Promise.all([
    refreshCaptures(queryClient),
    queryClient.invalidateQueries({ queryKey: queryKeys.proposals(captureId) }),
    refreshEntries(queryClient),
    // Evidence added, things to know checked (step 3).
    queryClient.invalidateQueries({ queryKey: queryKeys.skills }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSkillItems }),
  ]);
}

function refreshEntries(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.nextLessons }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSpaceEntries }),
    queryClient.invalidateQueries({ queryKey: queryKeys.typeSpaces }),
    queryClient.invalidateQueries({ queryKey: queryKeys.types }),
    queryClient.invalidateQueries({ queryKey: ['entry'] }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allEntryLinks }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allEntryProposals }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allFoundEntries }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allEntryTitles }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSearch }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSkillEvidence }),
    // A thing to know shows its lesson: its title, whether it was seen.
    queryClient.invalidateQueries({ queryKey: queryKeys.allSkillItems }),
  ]);
}

export function useFileCapture() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: FileCaptureInput }) =>
      repo.fileCaptureAsSession(id, input),
    onSuccess: () => refreshCaptures(queryClient),
  });
}

export function useUnfileCapture() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string; sessionId: string | null }) => repo.unfileCapture(id),
    onSuccess: (_result, { id, sessionId }) => {
      if (sessionId) queryClient.removeQueries({ queryKey: queryKeys.entry(sessionId) });
      return refreshAfterProposals(queryClient, id);
    },
  });
}

export function useProposals(captureId: string) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.proposals(captureId),
    queryFn: () => repo.listProposals(captureId),
  });
}

/** Files a saved capture with the AI, through the `api` Worker (spec 6.1 and 8.5). */
export function useFileWithAi() {
  const { api } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ captureId, spaceHint }: { captureId: string; spaceHint: string | null }) =>
      api.fileWithAi(captureId, spaceHint),
    // What the settings let the AI do alone is applied at once (spec 8.4).
    onSuccess: (_result, { captureId }) =>
      Promise.all([
        refreshAfterProposals(queryClient, captureId),
        queryClient.invalidateQueries({ queryKey: queryKeys.aiUsage }),
      ]),
  });
}

/** Guided space creation: nothing is stored until the user validates. */
export function useSetupQuestions() {
  const { api } = useServices();
  return useMutation({
    mutationFn: (request: SetupQuestionsRequest) => api.setupQuestions(request),
  });
}

export function useSetupProposal() {
  const { api } = useServices();
  return useMutation({
    mutationFn: (request: SetupProposalRequest) => api.setupProposal(request),
  });
}

/** "Proposer" in the type editor: nothing is stored until the type is saved. */
export function useTypeContents() {
  const { api } = useServices();
  return useMutation({ mutationFn: (typeId: string) => api.typeContents(typeId) });
}

export function useDecideProposals() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      captureId,
      accepted,
      edits,
    }: {
      captureId: string;
      accepted: string[];
      edits: Record<string, ProposalEdit>;
    }) => repo.decideProposals(captureId, accepted, edits),
    onSuccess: (_result, { captureId }) => refreshAfterProposals(queryClient, captureId),
  });
}

export function useUndoDecisions() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (captureId: string) => repo.undoDecisions(captureId),
    onSuccess: (_result, captureId) => refreshAfterProposals(queryClient, captureId),
  });
}

// AI settings (spec 8.4 and 8.7) -----------------------------------------------------------------

export function useAiProfileNotes() {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.aiProfile, queryFn: () => repo.getAiProfileNotes() });
}

export function useSaveAiProfileNotes() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (notes: string) => repo.saveAiProfileNotes(notes),
    onSuccess: (_result, notes) => queryClient.setQueryData(queryKeys.aiProfile, notes),
  });
}

export function useAiSettings() {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.aiSettings, queryFn: () => repo.getAiSettings() });
}

/** Saves at once, and shows the change at once: it comes back if the save fails. */
export function useSaveAiSettings() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<AiSettings>) => repo.saveAiSettings(patch),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.aiSettings });
      const before = queryClient.getQueryData<AiSettings>(queryKeys.aiSettings);
      if (before) queryClient.setQueryData(queryKeys.aiSettings, { ...before, ...patch });
      return { before };
    },
    onError: (_error, _patch, context) => {
      if (context?.before) queryClient.setQueryData(queryKeys.aiSettings, context.before);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.aiSettings }),
  });
}

export function useAiUsageToday() {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.aiUsage, queryFn: () => repo.getAiUsageToday() });
}

// An entry's links, and the AI on an entry (spec 6.5) --------------------------------------------

/** A link made or removed: the entry pages, and the path and tree of the skills. */
function linksChanged(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.allEntryLinks }),
    queryClient.invalidateQueries({ queryKey: queryKeys.skillLinks }),
    queryClient.invalidateQueries({ queryKey: queryKeys.skills }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSkillEvidence }),
  ]);
}

export function useEntryLinks(entryId: string) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.entryLinks(entryId),
    queryFn: () => repo.listEntryLinks(entryId),
  });
}

export function useRemoveLink() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (relationId: string) => repo.removeLink(relationId),
    onSuccess: () => linksChanged(queryClient),
  });
}

/**
 * Entries to link to or mention, by their title (spec 5 and 10.4), of one type when `typeId` is
 * given (a link field).
 */
export function useFindEntries(query: string, exclude: string, enabled = true, typeId = '') {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.foundEntries(query, exclude, typeId),
    // No entry to leave out, no type: none sent, an empty id is not one.
    queryFn: () =>
      repo.findEntries(query, {
        ...(exclude !== '' && { exclude }),
        ...(typeId !== '' && { typeId }),
        limit: 8,
      }),
    enabled,
    // The previous results stay while the next ones load: the list does not flicker.
    placeholderData: keepPreviousData,
  });
}

/**
 * The entry an action creates (step 7, lot 2): its answer as content, in the spaces of the entry it
 * ran on, linked to it. Returns the new entry's id.
 */
export function useCreateFromAction() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      /** The entry it ran on, linked to the new one; none for an action on a space. */
      sourceId: string | null;
      typeId: string;
      spaceIds: string[];
      title: string;
      content: unknown;
    }) => {
      const id = await repo.createEntry({
        typeId: input.typeId,
        spaceIds: input.spaceIds,
        title: input.title,
      });
      await repo.updateEntry(id, {
        content: input.content,
        content_text: docToText(input.content),
      });
      if (input.sourceId !== null) await repo.linkEntries(id, input.sourceId, 'related_to');
      return id;
    },
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.allSpaceEntries }),
        queryClient.invalidateQueries({ queryKey: queryKeys.typeSpaces }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allFoundEntries }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allSearch }),
        linksChanged(queryClient),
      ]),
  });
}

export function useLinkEntries() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ fromId, toId, kind }: { fromId: string; toId: string; kind: LinkKind }) =>
      repo.linkEntries(fromId, toId, kind),
    onSuccess: () => linksChanged(queryClient),
  });
}

/** Entries and sessions holding every word typed (spec 10.5): nothing typed, nothing searched. */
export function useSearch(query: string, options: SearchOptions, enabled = true) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.search(query, options),
    queryFn: () => repo.searchAll(query, options),
    enabled: enabled && query !== '',
    placeholderData: keepPreviousData,
  });
}

/**
 * The entries close in meaning to what was searched (step 11), from the Worker: none when Gemini
 * does not answer. Asked again only when what is searched changes.
 */
export function useMeaningSearch(query: string, options: SearchOptions, enabled = true) {
  const { api } = useServices();
  return useQuery({
    queryKey: queryKeys.searchMeaning(query, options),
    queryFn: () =>
      api.searchMeaning({
        query,
        ...(options.spaceId && { space_id: options.spaceId }),
        ...(options.typeId && { type_id: options.typeId }),
      }),
    enabled: enabled && query !== '',
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** The current titles of the entries a content mentions, sorted ids as the key. */
export function useEntryTitles(ids: readonly string[]) {
  const { repo } = useServices();
  const sorted = [...ids].sort();
  return useQuery({
    queryKey: queryKeys.entryTitles(sorted),
    queryFn: () => repo.getEntryTitles(sorted),
    enabled: sorted.length > 0,
    placeholderData: keepPreviousData,
  });
}

/** What the AI proposed for an entry and still waits: the review opens on it again. */
export function useEntryProposals(entryId: string) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.entryProposals(entryId),
    queryFn: () => repo.listEntryProposals(entryId),
  });
}

export function useProposalsById(ids: readonly string[], enabled = true) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.proposalsById(ids),
    queryFn: () => repo.listProposalsById([...ids]),
    enabled: enabled && ids.length > 0,
  });
}

export type EntryAiKind = 'enrich' | 'rewrite';

/** Étoffer or a rewrite, through the `api` Worker. */
export function useEntryAi() {
  const { api } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, entryId }: { kind: EntryAiKind; entryId: string }) =>
      kind === 'enrich' ? api.enrichEntry(entryId) : api.rewriteEntry(entryId),
    onSettled: () =>
      Promise.all([
        refreshEntries(queryClient),
        queryClient.invalidateQueries({ queryKey: queryKeys.aiUsage }),
      ]),
  });
}

export function useDecideEntryProposals() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      ids,
      accepted,
      edits,
    }: {
      ids: string[];
      accepted: string[];
      edits: Record<string, ProposalEdit>;
    }) => repo.decideEntryProposals(ids, accepted, edits),
    onSettled: () => refreshEntries(queryClient),
  });
}

export function useUndoEntryProposals() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => repo.undoEntryProposals(ids),
    onSettled: () => refreshEntries(queryClient),
  });
}

export function useViews(spaceId: string, enabled = true) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.views(spaceId),
    queryFn: () => repo.listViews(spaceId),
    enabled,
  });
}

export function useCreateView() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewView) => repo.createView(input),
    onSuccess: (view, input) => {
      // The new tab shows at once, without waiting for the list.
      queryClient.setQueryData<View[]>(queryKeys.views(input.spaceId), (old) =>
        old ? [...old, view] : old,
      );
      return queryClient.invalidateQueries({ queryKey: queryKeys.views(input.spaceId) });
    },
  });
}

/**
 * Changes a view of a space. The view shows the change at once (a click on a column header sorts
 * it straight away), and goes back if the change fails.
 */
export function useUpdateView(spaceId: string) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  const key = queryKeys.views(spaceId);
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: ViewPatch }) => repo.updateView(id, patch),
    onMutate: async ({ id, patch }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<View[]>(key);
      queryClient.setQueryData<View[]>(key, (old) =>
        old?.map((view) =>
          view.id === id
            ? {
                ...view,
                ...(patch.name !== undefined && { name: patch.name.trim() }),
                ...(patch.config !== undefined && { config: patch.config }),
              }
            : view,
        ),
      );
      return { before };
    },
    onError: (_error, _input, saved) => {
      if (saved?.before) queryClient.setQueryData(key, saved.before);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

/** The AI actions to offer (spec 8.11): the app's own, unless hidden, then the user's. */
export function useActions() {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.actions,
    queryFn: async () => shownActions(await repo.listActions()),
  });
}

export function useSaveAction() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SavedAction) => repo.saveAction(input),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.actions }),
  });
}

export function useRemoveAction() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: AiAction) => repo.removeAction(action),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.actions }),
  });
}

/** The automations to show and run (spec 8.11): the app's own on the skill type, then the user's. */
export function useAutomations() {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.automations,
    queryFn: async () => {
      const [stored, types] = await Promise.all([repo.listAutomations(), repo.listTypes()]);
      const skillType = types.find((type) => type.system_kind === 'skill');
      return shownAutomations(stored, skillType?.id ?? null);
    },
  });
}

export function useSaveAutomation() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SavedAutomation) => repo.saveAutomation(input),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.automations }),
  });
}

export function useRemoveAutomation() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (rule: Automation) => repo.removeAutomation(rule),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.automations }),
  });
}

/** The widgets of a dashboard; null while it was never changed. */
export function useDashboard(spaceId: string | null) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.dashboard(spaceId),
    queryFn: () => repo.getDashboard(spaceId),
  });
}

/**
 * The dashboards of these spaces, for the account's own until it is changed: null for one never
 * changed or that could not be read (the usual widgets then stand for it); pending while any loads.
 */
export function useSpaceDashboards(spaceIds: readonly string[]) {
  const { repo } = useServices();
  return useQueries({
    queries: spaceIds.map((spaceId) => ({
      queryKey: queryKeys.dashboard(spaceId),
      queryFn: () => repo.getDashboard(spaceId),
    })),
    combine: (results) => ({
      isPending: results.some((result) => result.isPending),
      widgets: results.map((result) => result.data ?? null),
    }),
  });
}

/** Saves a dashboard's widgets: shown at once, back as they were if saving fails. */
export function useSaveDashboard(spaceId: string | null) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  const key = queryKeys.dashboard(spaceId);
  return useMutation({
    mutationFn: (widgets: Widget[]) => repo.saveDashboard(spaceId, widgets),
    onMutate: async (widgets) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<Widget[] | null>(key);
      queryClient.setQueryData<Widget[] | null>(key, widgets);
      return { before };
    },
    onError: (_error, _widgets, saved) => {
      if (saved) queryClient.setQueryData(key, saved.before ?? null);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

export function useDeleteView(spaceId: string) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => repo.deleteView(id),
    onSuccess: (_result, id) => {
      queryClient.setQueryData<View[]>(queryKeys.views(spaceId), (old) =>
        old?.filter((view) => view.id !== id),
      );
      return queryClient.invalidateQueries({ queryKey: queryKeys.views(spaceId) });
    },
  });
}

/** Where the entries sit in a tier list (step 6). */
export function useTierPlacements(viewId: string, enabled = true) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.placements(viewId),
    queryFn: () => repo.listPlacements(viewId),
    enabled,
  });
}

/**
 * Moves entries in a tier list: into tiers at a rank, or back under the tiers. The list shows the
 * move at once, and goes back if it fails.
 */
export function useMovePlacements(viewId: string) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  const key = queryKeys.placements(viewId);
  return useMutation({
    mutationFn: async ({ place, unplace }: { place: NewPlacement[]; unplace: string[] }) => {
      await repo.placeEntries(viewId, place);
      await repo.unplaceEntries(viewId, unplace);
    },
    onMutate: async ({ place, unplace }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<TierPlacement[]>(key);
      const moved = new Set([...unplace, ...place.map((placement) => placement.entry_id)]);
      queryClient.setQueryData<TierPlacement[]>(key, (old) => [
        ...(old ?? []).filter((placement) => !moved.has(placement.entry_id)),
        ...place.map((placement) => ({ ...placement, view_id: viewId })),
      ]);
      return { before };
    },
    onError: (_error, _input, saved) => {
      queryClient.setQueryData(key, saved?.before);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

/**
 * A card moved to another column of a columns view: the field of its entry takes that option, or
 * is emptied. The view shows the move at once, and goes back if it fails.
 */
export function useSetEntryChoice(spaceId: string) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  const key = queryKeys.spaceEntries(spaceId);
  return useMutation({
    mutationFn: ({ entry, fields }: { entry: SpaceEntry; fields: Record<string, unknown> }) =>
      repo.updateEntry(entry.id, { fields }),
    onMutate: async ({ entry, fields }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<SpaceEntry[]>(key);
      queryClient.setQueryData<SpaceEntry[]>(key, (old) =>
        old?.map((candidate) => (candidate.id === entry.id ? { ...candidate, fields } : candidate)),
      );
      return { before };
    },
    onError: (_error, _input, saved) => {
      queryClient.setQueryData(key, saved?.before);
    },
    onSettled: () => refreshEntries(queryClient),
  });
}

/** The files of an entry (spec 8.8). */
export function useEntryFiles(entryId: string) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.entryFiles(entryId),
    queryFn: () => repo.listEntryFiles(entryId),
    // Without an entry (a training on a skill), nothing to read.
    enabled: entryId !== '',
  });
}

/** Links to open the files given, by file id: asked again before they expire. */
export function useFileUrls(entryId: string, files: readonly EntryFile[]) {
  const { repo } = useServices();
  const stored = files.filter((file) => file.extract_status !== 'uploading');
  return useQuery({
    queryKey: queryKeys.fileUrls(
      entryId,
      stored.map((file) => file.id),
    ),
    queryFn: async () => {
      const urls = await Promise.all(stored.map((file) => repo.fileUrl(file)));
      return Object.fromEntries(stored.map((file, index) => [file.id, urls[index] ?? '']));
    },
    enabled: stored.length > 0,
    staleTime: FILE_URL_STALE_MS,
    refetchInterval: FILE_URL_STALE_MS,
    placeholderData: keepPreviousData,
  });
}

/** Links to open these files, by file id (the photos of a capture, of the sessions shown). */
export function useFileLinks(fileIds: readonly string[]) {
  const { repo } = useServices();
  const sorted = [...new Set(fileIds)].sort();
  return useQuery({
    queryKey: queryKeys.fileLinks(sorted),
    queryFn: () => repo.fileUrls(sorted),
    enabled: sorted.length > 0,
    staleTime: FILE_URL_STALE_MS,
    refetchInterval: FILE_URL_STALE_MS,
    placeholderData: keepPreviousData,
  });
}

/** The first picture added to each entry, for the covers of a gallery. */
export function useEntryPictures(entryIds: readonly string[], enabled = true) {
  const { repo } = useServices();
  const sorted = [...entryIds].sort();
  return useQuery({
    queryKey: queryKeys.pictures(sorted),
    queryFn: () => repo.entryPictures(sorted),
    enabled: enabled && sorted.length > 0,
    staleTime: FILE_URL_STALE_MS,
    refetchInterval: FILE_URL_STALE_MS,
    placeholderData: keepPreviousData,
  });
}

/** A file was added or deleted: the files, the covers and the search follow. */
function refreshFiles(queryClient: ReturnType<typeof useQueryClient>, entryId: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.entryFiles(entryId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allPictures }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSearch }),
  ]);
}

export function useAddFile() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ entryId, file }: { entryId: string; file: File }) => repo.addFile(entryId, file),
    onSettled: (_file, _error, { entryId }) => refreshFiles(queryClient, entryId),
  });
}

const EXTRACT_KEY = ['extract-file'] as const;

interface ExtractInput {
  file: EntryFile;
  /** The content just sent; read again from the storage otherwise. */
  blob?: Blob;
}

/**
 * Reads the text of a PDF or a text file and saves it page by page. It goes on when the entry is
 * left: the search finds the pages once it is done.
 */
export function useExtractFile() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: EXTRACT_KEY,
    mutationFn: async ({ file, blob }: ExtractInput) => {
      try {
        const pages = await extractPages(blob ?? (await repo.readFile(file)), file.kind);
        await repo.saveFilePages(file.id, pages);
      } catch (error) {
        await repo.markFileFailed(file.id).catch(() => undefined);
        throw error;
      }
    },
    onSettled: (_result, _error, { file }) => refreshFiles(queryClient, file.entry_id),
  });
}

/** The files whose text is being read now, in this tab. */
export function useExtractingFiles(): ReadonlySet<string> {
  const ids = useMutationState({
    filters: { mutationKey: EXTRACT_KEY, status: 'pending' },
    select: (mutation) => (mutation.state.variables as ExtractInput | undefined)?.file.id ?? '',
  });
  return new Set(ids);
}

export function useDeleteFile() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: EntryFile) => repo.deleteFile(file.id),
    onSettled: (_result, _error, file) => refreshFiles(queryClient, file.entry_id),
  });
}

/** The transcripts of an entry's recordings (spec 8.8). */
export function useTranscripts(entryId: string) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.transcripts(entryId),
    queryFn: () => repo.listTranscripts(entryId),
  });
}

/** What a transcript says, read when it is opened. */
export function useTranscriptLines(transcriptId: string, enabled: boolean) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.transcriptLines(transcriptId),
    queryFn: () => repo.transcriptLines(transcriptId),
    enabled,
  });
}

export function useDeleteTranscript() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (transcript: Transcript) => repo.deleteTranscript(transcript.id),
    onSettled: (_result, _error, transcript) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.transcripts(transcript.entry_id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allSearch }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allSkillItems }),
      ]),
  });
}

/** What was kept about these links of a kind. */
export function useLinkPreviews(kind: PreviewKind, refs: readonly string[]) {
  const { repo } = useServices();
  const sorted = [...new Set(refs)].sort();
  return useQuery({
    queryKey: queryKeys.linkPreviews(kind, sorted),
    queryFn: () => repo.listLinkPreviews(kind, sorted),
    enabled: sorted.length > 0,
    placeholderData: keepPreviousData,
  });
}

export function useSaveLinkPreview() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (preview: LinkPreviewInput): Promise<LinkPreview> => repo.saveLinkPreview(preview),
    onSuccess: (_preview, { kind }) =>
      queryClient.invalidateQueries({ queryKey: ['link-previews', kind] }),
  });
}

/** The GitHub account given to DamdiPedia (step 10), or null. */
export function useGithubAccount() {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.githubAccount, queryFn: () => repo.getGithubAccount() });
}

/** Gives a GitHub token: checked by GitHub, kept encrypted by the Worker. */
export function useSaveGithubToken() {
  const { api } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => api.saveGithubToken(token),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.githubAccount }),
  });
}

export function useRemoveGithubAccount() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => repo.removeGithubAccount(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.githubAccount }),
  });
}

export function useSkills() {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.skills, queryFn: () => repo.listSkills() });
}

export function useCreateSkill() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewSkill) => repo.createSkill(input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.skills }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allSearch }),
      ]),
  });
}

export function useSkillItems(skillId: string) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.skillItems(skillId),
    queryFn: () => repo.listSkillItems(skillId),
    // Without a skill (a training on an entry), nothing to read.
    enabled: skillId !== '',
  });
}

/**
 * After a change to the things to know: the list, those not checked (the next step picks among
 * them), and the progress the skills show.
 */
function useItemsChanged(skillId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.skillItems(skillId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.openSkillItems }),
      refreshAutomated(queryClient),
    ]);
}

/** The Coach's path for a skill (spec 6.4): asked of the AI, nothing stored. */
export function useCoachPath() {
  const { api } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (skillId: string) => api.coachPath(skillId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.aiUsage }),
  });
}

/**
 * Keeps a path: adds the new things to know chosen, in its order, and when asked puts the things
 * to know in the order of the path (orderAfterPath). Returns the id of each step's thing to know,
 * null for a step not added.
 */
export function useKeepPath(skillId: string) {
  const { repo } = useServices();
  const changed = useItemsChanged(skillId);
  return useMutation({
    mutationFn: async ({
      steps,
      add,
      reorder,
    }: {
      steps: CoachPathStep[];
      add: ReadonlySet<number>;
      reorder: boolean;
    }) => {
      const ids: Array<string | null> = [];
      for (const [index, step] of steps.entries()) {
        if (step.item_id !== null) ids.push(step.item_id);
        else if (add.has(index)) ids.push((await repo.addSkillItem(skillId, step.label)).id);
        else ids.push(null);
      }
      if (reorder) {
        const items = await repo.listSkillItems(skillId);
        const order = orderAfterPath(
          items,
          ids.filter((id): id is string => id !== null),
        );
        if (order.some((id, index) => items[index]?.id !== id)) {
          await repo.reorderSkillItems(skillId, order);
        }
      }
      return ids;
    },
    onSettled: changed,
  });
}

/**
 * Copies a path into the notes of its skill, at their end, so that its advice stays in the base
 * (and in the export). `day` and `label`: as the notes show them.
 */
export function useCopyPathToNotes(skillId: string) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ saved, day, label }: { saved: SavedPath; day: string; label: string }) => {
      const entry = await repo.getEntry(skillId);
      if (!entry) throw new RepoError('not_found');
      const content = appendBlocks(entry.content, pathToBlocks(saved, day, label));
      await repo.updateEntry(skillId, { content, content_text: docToText(content) });
    },
    onSuccess: () => refreshEntries(queryClient),
  });
}

/** The things to know not checked yet, of every skill (spec 6.7). */
export function useOpenSkillItems(enabled = true) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.openSkillItems,
    queryFn: () => repo.listOpenSkillItems(),
    enabled,
  });
}

export function useNextStepSettings() {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.nextStep, queryFn: () => repo.getNextStepSettings() });
}

/** Shown at once on the screen; put back if it fails. */
export function useSaveNextStepSettings() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (settings: NextStepSettings) => repo.saveNextStepSettings(settings),
    onMutate: async (settings) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.nextStep });
      const before = queryClient.getQueryData<NextStepSettings>(queryKeys.nextStep);
      queryClient.setQueryData(queryKeys.nextStep, settings);
      return { before };
    },
    onError: (_error, _input, saved) => {
      if (saved?.before) queryClient.setQueryData(queryKeys.nextStep, saved.before);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.nextStep }),
  });
}

export function useAddSkillItem(skillId: string) {
  const { repo } = useServices();
  const changed = useItemsChanged(skillId);
  return useMutation({
    mutationFn: (label: string) => repo.addSkillItem(skillId, label),
    onSuccess: changed,
  });
}

/** Checked or renamed at once on the screen; put back if the change fails. */
export function useUpdateSkillItem(skillId: string) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  const changed = useItemsChanged(skillId);
  const key = queryKeys.skillItems(skillId);
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: SkillItemPatch }) =>
      repo.updateSkillItem(id, patch),
    onMutate: async ({ id, patch }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<SkillItem[]>(key);
      queryClient.setQueryData<SkillItem[]>(key, (old) =>
        old?.map((item) =>
          item.id === id
            ? {
                ...item,
                ...(patch.label !== undefined && { label: patch.label.trim() }),
                ...(patch.done !== undefined && { done: patch.done }),
              }
            : item,
        ),
      );
      return { before };
    },
    onError: (_error, _input, saved) => {
      if (saved?.before) queryClient.setQueryData(key, saved.before);
    },
    onSettled: changed,
  });
}

export function useDeleteSkillItem(skillId: string) {
  const { repo } = useServices();
  const changed = useItemsChanged(skillId);
  return useMutation({
    mutationFn: (id: string) => repo.deleteSkillItem(id),
    onSettled: changed,
  });
}

/** In the new order at once on the screen; put back if it fails. */
export function useReorderSkillItems(skillId: string) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  const key = queryKeys.skillItems(skillId);
  return useMutation({
    mutationFn: (ids: string[]) => repo.reorderSkillItems(skillId, ids),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<SkillItem[]>(key);
      const order = new Map(ids.map((id, index) => [id, index]));
      queryClient.setQueryData<SkillItem[]>(key, (old) =>
        old ? [...old].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)) : old,
      );
      return { before };
    },
    onError: (_error, _input, saved) => {
      if (saved?.before) queryClient.setQueryData(key, saved.before);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

export function useSetSkillLevel() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ skillId, level, day }: { skillId: string; level: SkillLevel; day: string }) =>
      repo.setSkillLevel(skillId, level, day),
    onSuccess: (_result, { skillId }) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.skills }),
        queryClient.invalidateQueries({ queryKey: queryKeys.entry(skillId) }),
      ]),
  });
}

/** What proves a skill, the latest first (spec 6.4). */
export function useSkillEvidence(skillId: string) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.skillEvidence(skillId),
    queryFn: () => repo.listSkillEvidence(skillId),
  });
}

export function useSkillLinks() {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.skillLinks, queryFn: () => repo.listSkillLinks() });
}

export function useGoals() {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.goals, queryFn: () => repo.listGoals() });
}

export function useCreateGoal() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewSkill) => repo.createGoal(input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.goals }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allSearch }),
      ]),
  });
}

/** A question to the Memory, as it goes (spec 6.3, 8.6). */
export interface MemoryAnswer {
  question: string;
  mode: MemoryMode;
  /** For an action: what it runs on, and what it gives. */
  action?: MemoryActionTarget;
  /** An action's changes, stored on the entry after the answer. */
  proposals?: { pending: number; applied: number };
  status: 'asking' | 'done' | 'error';
  /** What it did, in order. */
  steps: string[];
  /** The sources it read, by their reference: e3, p2… */
  sources: Record<string, MemorySource>;
  answer: string | null;
  error: unknown;
}

function withEvent(state: MemoryAnswer, event: MemoryEvent): MemoryAnswer {
  switch (event.type) {
    case 'step':
      return { ...state, steps: [...state.steps, event.text] };
    case 'source':
      return { ...state, sources: { ...state.sources, [event.source.ref]: event.source } };
    case 'answer':
      // Proposals come after the answer: the run goes on until they are stored.
      return {
        ...state,
        status: state.action?.output === 'proposals' ? state.status : 'done',
        answer: event.text,
        mode: event.mode,
      };
    case 'proposals':
      return { ...state, proposals: { pending: event.pending, applied: event.applied } };
    default:
      return state;
  }
}

/**
 * Asks the Memory: started by the user's gesture (not by an effect, which would ask twice), the
 * question before stopped when another is asked or the screen goes away.
 */
export function useMemoryAsk() {
  const { api } = useServices();
  const queryClient = useQueryClient();
  const [state, setState] = useState<MemoryAnswer | null>(null);
  const running = useRef<AbortController | null>(null);

  useEffect(() => () => running.current?.abort(), []);

  const ask = useCallback(
    (question: string, mode: MemoryMode, action?: MemoryActionTarget) => {
      running.current?.abort();
      const controller = new AbortController();
      running.current = controller;
      const update = (change: (current: MemoryAnswer) => MemoryAnswer) => {
        if (!controller.signal.aborted) setState((current) => current && change(current));
      };
      setState({
        question,
        mode,
        ...(action ? { action } : {}),
        status: 'asking',
        steps: [],
        sources: {},
        answer: null,
        error: null,
      });
      const onEvent = (event: MemoryEvent) => {
        update((current) => withEvent(current, event));
        if (event.type === 'proposals' && action?.entry_id) {
          void queryClient.invalidateQueries({
            queryKey: queryKeys.entryProposals(action.entry_id),
          });
        }
      };
      (action === undefined
        ? api.askMemory(question, mode, onEvent, controller.signal)
        : api.askMemory(question, mode, onEvent, controller.signal, action)
      )
        .then(() => update((current) => ({ ...current, status: 'done' })))
        .catch((error: unknown) => update((current) => ({ ...current, status: 'error', error })))
        .finally(() => void queryClient.invalidateQueries({ queryKey: queryKeys.aiUsage }));
    },
    [api, queryClient],
  );

  const reset = useCallback(() => {
    running.current?.abort();
    running.current = null;
    setState(null);
  }, []);

  return { state, ask, reset };
}

/** Reads a YouTube playlist through the `api` Worker (spec 8.8): nothing is stored yet. */
export function useReadPlaylist() {
  const { api } = useServices();
  return useMutation({ mutationFn: (url: string) => api.youtubePlaylist(url) });
}

/** Reads YouTube videos through the `api` Worker: title, length, description, and whether they can be transcribed. */
export function useReadVideo() {
  const { api } = useServices();
  return useMutation({ mutationFn: (videoId: string) => api.youtubeVideos([videoId]) });
}

/** Imports one video as a lesson of the space; the type and gallery the first time. */
export function useImportVideo() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ spaceId, video }: { spaceId: string; video: NewVideoLesson }) =>
      repo.importVideo(spaceId, video),
    onSuccess: (_result, { spaceId }) =>
      Promise.all([
        refreshEntries(queryClient),
        queryClient.invalidateQueries({ queryKey: queryKeys.views(spaceId) }),
      ]),
  });
}

/** Imports the playlist read: its Source, its lessons, the type and gallery the first time. */
export function useImportPlaylist() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ spaceId, playlist }: { spaceId: string; playlist: YoutubePlaylist }) =>
      repo.importPlaylist(spaceId, playlist),
    onSuccess: (_result, { spaceId }) =>
      Promise.all([
        refreshEntries(queryClient),
        queryClient.invalidateQueries({ queryKey: queryKeys.views(spaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.nextLessons }),
      ]),
  });
}

/** A path of skills proposed from a source (lot added to step 4): asked of the AI, nothing stored. */
export function useBuildSourcePath() {
  const { api } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: SourcePathRequest) => api.sourcePath(request),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.aiUsage }),
  });
}

/** Creates the path kept: its skills, things to know with their resources, and links. */
export function useApplySourcePath() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      spaceId,
      sourceId,
      skills,
    }: {
      spaceId: string;
      sourceId: string;
      skills: PathSkill[];
    }) => repo.applySourcePath(spaceId, sourceId, skills),
    onSuccess: () =>
      Promise.all([
        refreshEntries(queryClient),
        queryClient.invalidateQueries({ queryKey: queryKeys.skills }),
        queryClient.invalidateQueries({ queryKey: queryKeys.skillLinks }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allSkillItems }),
      ]),
  });
}

/** The next lesson of each playlist (spec 6.7). */
export function useNextLessons(enabled = true) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.nextLessons,
    queryFn: () => repo.listNextLessons(),
    enabled,
  });
}

/** « C'est vue »: the lesson is checked as seen, its other fields kept. */
export function useMarkLessonSeen() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (lesson: NextLesson) =>
      repo.updateEntry(lesson.lesson_id, {
        fields: { ...lesson.lesson_fields, [LESSON_FIELDS.seen]: true },
      }),
    onSuccess: () => refreshEntries(queryClient),
  });
}

/** A training with its exercises (spec 6.6). */
export function useTraining(id: string) {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.training(id), queryFn: () => repo.getTraining(id) });
}

export function useStartTraining() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewTraining) => repo.startTraining(input),
    onSuccess: () => refreshAutomated(queryClient),
  });
}

/** A training written by the AI (spec 6.6): one call, nothing stored yet. */
export function useGenerateTraining() {
  const { api } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: Omit<TrainingGenerateRequest, 'now'>) => api.generateTraining(request),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.aiUsage }),
  });
}

/** The answer kept, and shown at once in the training read before. */
export function useAnswerTrainingItem(trainingId: string) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      itemId,
      answer,
      result,
      fileId = null,
    }: {
      itemId: string;
      answer: TrainingAnswer;
      /** None while the answer waits for the AI. */
      result: TrainingResult | null;
      fileId?: string | null;
    }) => repo.answerTrainingItem(itemId, answer, result, fileId),
    onSuccess: (_nothing, { itemId, answer, result, fileId = null }) =>
      queryClient.setQueryData<Training | null>(queryKeys.training(trainingId), (old) =>
        old
          ? {
              ...old,
              items: old.items.map((item) =>
                item.id === itemId
                  ? {
                      ...item,
                      answer,
                      result,
                      answer_file_id: fileId,
                      answered_at: result === null ? null : new Date().toISOString(),
                    }
                  : item,
              ),
            }
          : old,
      ),
  });
}

/**
 * « Corriger mes réponses » (spec 8.10): the AI corrects the answers waiting for it, photos of the
 * paper included (files of the training already sent), then the corrections are kept.
 */
export function useCorrectTraining(trainingId: string) {
  const { api, repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (photoIds: string[]) => {
      const { corrections } = await api.correctTraining({
        training_id: trainingId,
        photo_ids: photoIds,
      });
      await repo.correctTraining(trainingId, corrections);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.training(trainingId) }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.aiUsage }),
  });
}

/** The end of a training: its score, and a new session in the Journal. */
export function useFinishTraining(trainingId: string) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: FinishTrainingInput) => repo.finishTraining(trainingId, input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.training(trainingId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.entry(trainingId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.sessions }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allDays }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allEntryLinks }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allSearch }),
      ]),
  });
}

/** The review kept: the skills and their things to know show it. */
export function useReviewTraining(trainingId: string) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (review: TrainingReview) => repo.reviewTraining(trainingId, review),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.training(trainingId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.skills }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allSkillItems }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allSkillEvidence }),
        queryClient.invalidateQueries({ queryKey: queryKeys.allEntryLinks }),
        queryClient.invalidateQueries({ queryKey: queryKeys.nextStep }),
        refreshAutomated(queryClient),
      ]),
  });
}
