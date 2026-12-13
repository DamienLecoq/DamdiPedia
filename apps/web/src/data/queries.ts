import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../services';
import type { NewEntry, SpaceInput, SpacePatch, TypeInput } from './repo';

export const queryKeys = {
  spaces: ['spaces'] as const,
  types: ['types'] as const,
  typeSpaces: ['type-spaces'] as const,
  allSpaceEntries: ['space-entries'] as const,
  spaceEntries: (spaceId: string) => ['space-entries', spaceId] as const,
  entry: (id: string) => ['entry', id] as const,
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

export function useEntry(id: string) {
  const { repo } = useServices();
  return useQuery({ queryKey: queryKeys.entry(id), queryFn: () => repo.getEntry(id) });
}

export function useCreateSpace() {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SpaceInput) => repo.createSpace(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.spaces }),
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
