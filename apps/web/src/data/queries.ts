import type { ProposalEdit, SetupProposalRequest, SetupQuestionsRequest } from '@damdipedia/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../services';
import {
  repoErrorCode,
  type FileCaptureInput,
  type NewEntry,
  type NewSpaceWithTypes,
  type Repo,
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
};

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
    },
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

/** After proposals are applied or undone: entries may have been created, changed or removed. */
function refreshAfterProposals(queryClient: ReturnType<typeof useQueryClient>, captureId: string) {
  return Promise.all([
    refreshCaptures(queryClient),
    queryClient.invalidateQueries({ queryKey: queryKeys.proposals(captureId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allSpaceEntries }),
    queryClient.invalidateQueries({ queryKey: queryKeys.typeSpaces }),
    queryClient.invalidateQueries({ queryKey: ['entry'] }),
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
    onSuccess: (_result, { captureId }) =>
      Promise.all([
        refreshCaptures(queryClient),
        queryClient.invalidateQueries({ queryKey: queryKeys.proposals(captureId) }),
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
