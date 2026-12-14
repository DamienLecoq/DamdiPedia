import type {
  AiSettings,
  ProposalEdit,
  SetupProposalRequest,
  SetupQuestionsRequest,
} from '@damdipedia/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../services';
import {
  repoErrorCode,
  type FileCaptureInput,
  type LinkKind,
  type NewEntry,
  type NewSpaceWithTypes,
  type Repo,
  type SearchOptions,
  type SpaceInput,
  type SpacePatch,
  type TypeInput,
} from './repo';

export const queryKeys = {
  spaces: ['spaces'] as const,
  types: ['types'] as const,
  typeSpaces: ['type-spaces'] as const,
  allSpaceEntries: ['space-entries'] as const,
  spaceEntries: (spaceId: string) => ['space-entries', spaceId] as const,
  entry: (id: string) => ['entry', id] as const,
  pendingCaptures: ['captures', 'pending'] as const,
  sessions: ['sessions'] as const,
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
  foundEntries: (query: string, exclude: string) => ['find-entries', query, exclude] as const,
  allEntryTitles: ['entry-titles'] as const,
  allSearch: ['search'] as const,
  search: (query: string, options: SearchOptions) =>
    ['search', query, options.spaceId ?? '', options.typeId ?? '', options.limit ?? 0] as const,
  entryTitles: (ids: readonly string[]) => ['entry-titles', ...ids] as const,
  trash: ['trash'] as const,
  versions: (entryId: string) => ['versions', entryId] as const,
};

/** An entry came back, went for good or changed back: every list that shows entries follows. */
function refreshEntryLists(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.trash }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSpaceEntries }),
    queryClient.invalidateQueries({ queryKey: queryKeys.sessions }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allEntryLinks }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allFoundEntries }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allEntryTitles }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSearch }),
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

export function useSpaceEntries(spaceId: string) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.spaceEntries(spaceId),
    queryFn: () => repo.listSpaceEntries(spaceId),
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
      void queryClient.invalidateQueries({ queryKey: queryKeys.trash });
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
 * Saves a text as a capture: the one already saved for this text while it is not filed, or a new
 * one (it was filed or discarded meanwhile, from another screen).
 */
async function saveCapture(repo: Repo, id: string | null, text: string) {
  if (id) {
    try {
      return await repo.updateCaptureText(id, text);
    } catch (error) {
      if (repoErrorCode(error) !== 'not_found') throw error;
    }
  }
  return repo.createCapture(text);
}

export function useSaveCapture() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, text }: { id: string | null; text: string }) => saveCapture(repo, id, text),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.pendingCaptures }),
  });
}

export function useDiscardCapture() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => repo.discardCapture(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.pendingCaptures }),
  });
}

function refreshCaptures(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.pendingCaptures }),
    queryClient.invalidateQueries({ queryKey: queryKeys.sessions }),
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
  ]);
}

function refreshEntries(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.allSpaceEntries }),
    queryClient.invalidateQueries({ queryKey: queryKeys.typeSpaces }),
    queryClient.invalidateQueries({ queryKey: queryKeys.types }),
    queryClient.invalidateQueries({ queryKey: ['entry'] }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allEntryLinks }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allEntryProposals }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allFoundEntries }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allEntryTitles }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSearch }),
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
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.allEntryLinks }),
  });
}

/** Entries to link to or mention, by their title (spec 5 and 10.4). */
export function useFindEntries(query: string, exclude: string, enabled = true) {
  const { repo } = useServices();
  return useQuery({
    queryKey: queryKeys.foundEntries(query, exclude),
    // No entry to leave out: none sent, an empty id is not one.
    queryFn: () => repo.findEntries(query, { ...(exclude !== '' && { exclude }), limit: 8 }),
    enabled,
    // The previous results stay while the next ones load: the list does not flicker.
    placeholderData: keepPreviousData,
  });
}

export function useLinkEntries() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ fromId, toId, kind }: { fromId: string; toId: string; kind: LinkKind }) =>
      repo.linkEntries(fromId, toId, kind),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.allEntryLinks }),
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
