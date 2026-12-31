import { EXERCISE_KINDS, isNotebookUrl, NOTEBOOK_URL_MAX, type Space } from '@damdipedia/shared';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  BackLink,
  Card,
  CardTitle,
  FormField,
  LoadError,
  Loading,
  PageTitle,
  Problem,
  TypeIcon,
} from '@/components/common';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyCard } from '@/components/EmptyCard';
import { ColorSwatches } from '@/components/pickers';
import { Button } from '@/components/ui/button';
import { Checkbox, Textarea } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import {
  useDeleteSpace,
  useSetSpaceTypes,
  useSpaces,
  useTypes,
  useTypeSpaces,
  useUpdateSpace,
} from '@/data/queries';
import { isSpaceColor, type SpaceColor } from '@/lib/space-colors';
import { common } from '@/texts/common';
import { describeError } from '@/texts/errors';
import { notebookText } from '@/texts/notebook';
import { spacesText } from '@/texts/spaces';
import { formatHints, formatNames } from '@/texts/training';
import { typesText } from '@/texts/types';
import type { TypeEditorState } from '@/type-editor/draft';

export function SpaceSettingsPage() {
  const { spaceId = '' } = useParams();
  const spaces = useSpaces();

  if (spaces.isPending) return <Loading />;
  if (spaces.isError)
    return <LoadError error={spaces.error} onRetry={() => void spaces.refetch()} />;
  const space = spaces.data.find((candidate) => candidate.id === spaceId);
  if (!space) return <EmptyCard>{spacesText.notFound}</EmptyCard>;
  return <SpaceSettings key={space.id} space={space} />;
}

function SpaceSettings({ space }: { space: Space }) {
  return (
    <>
      <BackLink to={`/espaces/${space.id}`}>{spacesText.backTo(space.name)}</BackLink>
      <PageTitle>{spacesText.settingsTitle}</PageTitle>
      <GeneralCard space={space} />
      <TrainingFormatsCard space={space} />
      <ProposedTypesCard space={space} />
      <ArchiveCard space={space} />
      <DeleteCard space={space} />
    </>
  );
}

function GeneralCard({ space }: { space: Space }) {
  const updateSpace = useUpdateSpace();
  const [name, setName] = useState(space.name);
  const [color, setColor] = useState<SpaceColor>(isSpaceColor(space.color) ? space.color : 'slate');
  const [description, setDescription] = useState(space.description ?? '');
  const [notebook, setNotebook] = useState(space.notebook_url ?? '');
  const [notebookTouched, setNotebookTouched] = useState(false);

  const changes = {
    name: name.trim(),
    color,
    description: description.trim() || null,
    notebook_url: notebook.trim() || null,
  };
  const badNotebook = changes.notebook_url !== null && !isNotebookUrl(changes.notebook_url);
  const dirty =
    changes.name !== space.name ||
    changes.color !== space.color ||
    changes.description !== space.description ||
    changes.notebook_url !== space.notebook_url;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotebookTouched(true);
    if (!changes.name || badNotebook) return;
    updateSpace.mutate({ id: space.id, patch: changes });
  }

  return (
    <Card labelledBy="space-general">
      <CardTitle id="space-general">{spacesText.general}</CardTitle>
      <form className="flex flex-col gap-5" onSubmit={save}>
        <FormField label={spacesText.name} htmlFor="space-name">
          <Input
            id="space-name"
            required
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </FormField>
        <div className="flex flex-col gap-2">
          <p id="space-color" className="text-[15px] font-extrabold text-sidebar-foreground">
            {spacesText.color}
          </p>
          <ColorSwatches value={color} onChange={setColor} labelledBy="space-color" />
        </div>
        <FormField
          label={
            <>
              {spacesText.description}{' '}
              <span className="font-bold text-muted-foreground">({common.optional})</span>
            </>
          }
          htmlFor="space-description"
        >
          <Textarea
            id="space-description"
            rows={2}
            maxLength={400}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </FormField>
        <FormField
          label={
            <>
              {notebookText.link}{' '}
              <span className="font-bold text-muted-foreground">({common.optional})</span>
            </>
          }
          htmlFor="space-notebook"
          hint={notebookText.linkHint}
          problem={notebookTouched && badNotebook ? notebookText.badLink : undefined}
        >
          <Input
            id="space-notebook"
            inputMode="url"
            maxLength={NOTEBOOK_URL_MAX}
            placeholder={notebookText.linkPlaceholder}
            value={notebook}
            onChange={(event) => setNotebook(event.target.value)}
            onBlur={() => setNotebookTouched(true)}
          />
        </FormField>
        {updateSpace.isError && <Problem>{describeError(updateSpace.error)}</Problem>}
        <div className="flex items-center gap-4">
          <Button type="submit" disabled={!dirty || !changes.name || updateSpace.isPending}>
            {updateSpace.isPending ? common.saving : common.save}
          </Button>
          {updateSpace.isSuccess && !dirty && (
            <p role="status" className="text-sm font-bold text-accent-foreground">
              {common.saved}
            </p>
          )}
        </div>
      </form>
    </Card>
  );
}

/** The formats « S’entraîner » offers first in this space, in the order they were ticked. */
function TrainingFormatsCard({ space }: { space: Space }) {
  const updateSpace = useUpdateSpace();
  const chosen = space.training_formats;
  const toggle = (kind: string, checked: boolean) => {
    const next = checked
      ? [...chosen.filter((k) => k !== kind), kind]
      : chosen.filter((k) => k !== kind);
    updateSpace.mutate({ id: space.id, patch: { training_formats: next } });
  };

  return (
    <Card labelledBy="space-formats">
      <CardTitle id="space-formats">{spacesText.trainingFormats}</CardTitle>
      <p className="text-muted-foreground">{spacesText.trainingFormatsIntro}</p>
      <ul className="flex flex-col gap-1">
        {EXERCISE_KINDS.map((kind) => (
          <li key={kind}>
            <label className="flex min-h-11 items-center gap-3 rounded-xl px-2 hover:bg-secondary">
              <Checkbox
                checked={chosen.includes(kind)}
                disabled={updateSpace.isPending}
                onChange={(event) => toggle(kind, event.target.checked)}
              />
              <span className="flex flex-col py-1">
                <span className="font-bold">{formatNames[kind]}</span>
                <span className="text-sm text-muted-foreground">{formatHints[kind]}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {updateSpace.isError && <Problem>{describeError(updateSpace.error)}</Problem>}
    </Card>
  );
}

function ProposedTypesCard({ space }: { space: Space }) {
  const types = useTypes();
  const typeSpaces = useTypeSpaces();
  const setSpaceTypes = useSetSpaceTypes();

  let body;
  if (types.isPending || typeSpaces.isPending) {
    body = <Loading />;
  } else if (types.isError || typeSpaces.isError) {
    body = (
      <LoadError
        error={types.error ?? typeSpaces.error}
        onRetry={() => void Promise.all([types.refetch(), typeSpaces.refetch()])}
      />
    );
  } else {
    const userTypes = types.data.filter((type) => type.system_kind === null);
    const selected = new Set(
      typeSpaces.data.filter((link) => link.space_id === space.id).map((link) => link.type_id),
    );
    const toggle = (typeId: string, checked: boolean) => {
      const next = new Set(selected);
      if (checked) next.add(typeId);
      else next.delete(typeId);
      setSpaceTypes.mutate({ spaceId: space.id, typeIds: [...next] });
    };
    body =
      userTypes.length === 0 ? (
        <p className="text-muted-foreground">
          {spacesText.noTypes}{' '}
          <Link
            to="/reglages/types"
            className="font-extrabold text-info underline underline-offset-4"
          >
            {typesText.title}
          </Link>
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {userTypes.map((type) => {
            return (
              <li key={type.id} className="flex items-center gap-2">
                <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 hover:bg-secondary">
                  <Checkbox
                    checked={selected.has(type.id)}
                    disabled={setSpaceTypes.isPending}
                    onChange={(event) => toggle(type.id, event.target.checked)}
                  />
                  <TypeIcon icon={type.icon} className="size-5 text-muted-foreground" />
                  <span className="min-w-0 font-bold break-words">{type.name}</span>
                </label>
                <Link
                  to={`/reglages/types/${type.id}`}
                  state={
                    { fromSpace: { id: space.id, name: space.name } } satisfies TypeEditorState
                  }
                  aria-label={spacesText.editTypeNamed(type.name)}
                  className="flex min-h-11 shrink-0 items-center rounded-xl px-3 font-extrabold text-info hover:bg-secondary"
                >
                  {spacesText.editType}
                </Link>
              </li>
            );
          })}
        </ul>
      );
  }

  return (
    <Card labelledBy="space-types">
      <CardTitle id="space-types">{spacesText.proposedTypes}</CardTitle>
      <p className="text-muted-foreground">{spacesText.proposedTypesIntro}</p>
      {body}
      {setSpaceTypes.isError && <Problem>{describeError(setSpaceTypes.error)}</Problem>}
    </Card>
  );
}

function ArchiveCard({ space }: { space: Space }) {
  const updateSpace = useUpdateSpace();
  const archived = space.archived_at !== null;

  return (
    <Card labelledBy="space-archive">
      <CardTitle id="space-archive">{spacesText.archiveTitle}</CardTitle>
      <p className="text-muted-foreground">{spacesText.archiveIntro}</p>
      {updateSpace.isError && <Problem>{describeError(updateSpace.error)}</Problem>}
      <Button
        variant="outline"
        className="self-start"
        disabled={updateSpace.isPending}
        onClick={() => updateSpace.mutate({ id: space.id, patch: { archived: !archived } })}
      >
        {archived ? spacesText.unarchive : spacesText.archive}
      </Button>
    </Card>
  );
}

function DeleteCard({ space }: { space: Space }) {
  const navigate = useNavigate();
  const deleteSpace = useDeleteSpace();
  const [confirming, setConfirming] = useState(false);

  async function confirm() {
    try {
      await deleteSpace.mutateAsync(space.id);
      setConfirming(false);
      await navigate('/', { replace: true });
    } catch {
      // Shown in the dialog from the mutation state.
    }
  }

  return (
    <Card labelledBy="space-delete">
      <CardTitle id="space-delete">{spacesText.deleteTitle}</CardTitle>
      <p className="text-muted-foreground">{spacesText.deleteIntro}</p>
      <Button
        variant="outline"
        className="self-start"
        onClick={() => {
          deleteSpace.reset();
          setConfirming(true);
        }}
      >
        {spacesText.delete}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={spacesText.deleteConfirmTitle(space.name)}
        body={spacesText.deleteConfirmBody}
        confirmLabel={spacesText.deleteConfirm}
        busy={deleteSpace.isPending}
        problem={deleteSpace.isError ? describeError(deleteSpace.error) : undefined}
        onConfirm={() => void confirm()}
      />
    </Card>
  );
}
