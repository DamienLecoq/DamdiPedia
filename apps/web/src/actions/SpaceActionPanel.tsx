import {
  actionEntryTitle,
  answerToDoc,
  resultTypeFor,
  type AiAction,
  type Space,
} from '@damdipedia/shared';
import { useNavigate } from 'react-router';
import { useCreateFromAction, useTypeSpaces, useTypes, type MemoryAnswer } from '@/data/queries';
import { formatCalendarDay, localDay } from '@/lib/dates';
import { actionsText } from '@/texts/actions';
import { ActionRun } from './ActionRun';

/**
 * An action run on a whole space (step 7, lot 3): its answer, and for an action that creates an
 * entry, the entry of the space it gives: « Bilan du mois : Guitare (24 décembre 2026) ».
 */
export function SpaceActionPanel({
  space,
  action,
  state,
  onRun,
  onClose,
}: {
  space: Space;
  action: AiAction;
  state: MemoryAnswer;
  onRun: (mode: AiAction['knowledge']) => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const types = useTypes();
  const typeSpaces = useTypeSpaces();
  const create = useCreateFromAction();
  const typeId =
    action.output === 'new_entry'
      ? resultTypeFor(
          action,
          { type_id: '', space_ids: [space.id] },
          (types.data ?? []).map((type) => ({
            id: type.id,
            system_kind: type.system_kind,
            space_ids: (typeSpaces.data ?? [])
              .filter((link) => link.type_id === type.id)
              .map((link) => link.space_id),
          })),
        )
      : null;
  const typeName = types.data?.find((type) => type.id === typeId)?.name ?? null;

  function createEntry() {
    if (typeId === null || state.answer === null) return;
    const sources = state.sources;
    create.mutate(
      {
        sourceId: null,
        typeId,
        spaceIds: [space.id],
        title: actionEntryTitle(action.name, `${space.name} (${formatCalendarDay(localDay())})`),
        content: answerToDoc(state.answer, (ref) => {
          const source = sources[ref];
          return source?.kind === 'entry' ? { id: source.entry_id, label: source.title } : null;
        }),
      },
      {
        onSuccess: (id) => {
          onClose();
          void navigate(`/fiches/${id}`);
        },
      },
    );
  }

  return (
    <ActionRun
      name={action.name}
      state={state}
      {...(action.output === 'new_entry'
        ? {
            create: {
              summary:
                typeName === null ? null : actionsText.willCreateInSpace(typeName, space.name),
              pending: create.isPending,
              error: create.isError ? create.error : null,
              onCreate: createEntry,
            },
          }
        : {})}
      onWiden={() => onRun('base_general')}
      onRetry={() => onRun(state.mode)}
      onClose={onClose}
    />
  );
}
