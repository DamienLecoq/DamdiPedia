import {
  blockNode,
  type DocNode,
  kindHasOptions,
  TYPE_EDITOR_FIELD_KINDS,
  type EntryType,
  type FieldDef,
  type FieldKind,
} from '@damdipedia/shared';
import { ArrowDown, ArrowUp, Sparkles, Trash2 } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useBlocker, useNavigate, useParams } from 'react-router';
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
import { MoreMenu } from '@/components/MoreMenu';
import { NumberInput } from '@/components/NumberInput';
import { IconPicker } from '@/components/pickers';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Checkbox, NativeSelect } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useDeleteType, useTypeBlocks, useTypes, useUpdateType } from '@/data/queries';
import { blocksText } from '@/texts/blocks';
import { common } from '@/texts/common';
import { describeError } from '@/texts/errors';
import { fieldKindLabels, typesText } from '@/texts/types';
import {
  cleanDraft,
  draftOf,
  draftProblems,
  isValidDraft,
  moveField,
  newField,
  sameDraft,
  templateOf,
  type TypeDraft,
} from '@/type-editor/draft';
import { OptionsEditor } from '@/type-editor/OptionsEditor';

const ContentEditor = lazy(() => import('@/editor/ContentEditor'));

export function TypeEditorPage() {
  const { typeId = '' } = useParams();
  const types = useTypes();

  if (types.isPending) return <Loading />;
  if (types.isError) return <LoadError error={types.error} onRetry={() => void types.refetch()} />;
  const type = types.data.find((candidate) => candidate.id === typeId);
  if (!type) return <EmptyCard>{typesText.notFound}</EmptyCard>;
  return <TypeEditor key={type.id} type={type} types={types.data} />;
}

function TypeEditor({ type, types }: { type: EntryType; types: EntryType[] }) {
  const navigate = useNavigate();
  const updateType = useUpdateType();
  const deleteType = useDeleteType();
  const [draft, setDraft] = useState<TypeDraft>(() => draftOf(type));
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const proposeBlocks = useTypeBlocks();
  // The template editor starts again from `start` when blocks are added to it.
  const [templateStart, setTemplateStart] = useState<{ doc: DocNode | null; version: number }>({
    doc: type.template,
    version: 0,
  });
  const leaving = useRef(false);

  const dirty = !sameDraft(draft, draftOf(type));
  const problems = draftProblems(draft);
  const valid = isValidDraft(draft);

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !leaving.current && currentLocation.pathname !== nextLocation.pathname,
  );

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function setFields(update: (fields: FieldDef[]) => FieldDef[]) {
    setDraft((current) => ({ ...current, fields: update(current.fields) }));
  }

  function save() {
    const cleaned = cleanDraft(draft);
    updateType.mutate(
      { id: type.id, patch: cleaned },
      { onSuccess: (saved) => setDraft(draftOf(saved)) },
    );
  }

  async function propose() {
    let blocks;
    try {
      ({ blocks } = await proposeBlocks.mutateAsync(type.id));
    } catch {
      // Shown under the button from the mutation state.
      return;
    }
    if (blocks.length === 0) return;
    const before = draft.template?.content ?? [];
    const doc: DocNode = {
      type: 'doc',
      content: [...before, ...blocks.map(blockNode), { type: 'paragraph' }],
    };
    setDraft((current) => ({ ...current, template: doc }));
    setTemplateStart((current) => ({ doc, version: current.version + 1 }));
  }

  async function remove() {
    try {
      await deleteType.mutateAsync(type.id);
      leaving.current = true;
      setConfirmingDelete(false);
      await navigate('/reglages/types', { replace: true });
    } catch {
      // Shown in the dialog from the mutation state.
    }
  }

  return (
    <>
      <BackLink to="/reglages/types">{typesText.back}</BackLink>
      <header className="flex items-center gap-4">
        <TypeIcon icon={draft.icon} className="size-8 shrink-0 text-sidebar-foreground" />
        <PageTitle className="min-w-0 flex-1 truncate">{draft.name.trim() || type.name}</PageTitle>
        {type.system_kind === null && (
          <MoreMenu>
            <DropdownMenuItem
              onSelect={() => {
                deleteType.reset();
                setConfirmingDelete(true);
              }}
            >
              <Trash2 aria-hidden="true" />
              {typesText.deleteType}
            </DropdownMenuItem>
          </MoreMenu>
        )}
      </header>

      <Card labelledBy="type-general">
        <CardTitle id="type-general">{typesText.general}</CardTitle>
        <FormField label={typesText.name} htmlFor="type-name" problem={problems.name}>
          <Input
            id="type-name"
            maxLength={60}
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </FormField>
        <div className="flex flex-col gap-2">
          <p id="type-icon" className="text-[15px] font-extrabold text-sidebar-foreground">
            {typesText.icon}
          </p>
          <IconPicker
            value={draft.icon}
            onChange={(icon) => setDraft({ ...draft, icon })}
            labelledBy="type-icon"
          />
        </div>
      </Card>

      <Card labelledBy="type-fields">
        <CardTitle id="type-fields">{typesText.fields}</CardTitle>
        <p className="text-muted-foreground">{typesText.fieldsIntro}</p>
        {draft.fields.length === 0 ? (
          <p className="text-muted-foreground">{typesText.noFields}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {draft.fields.map((def, index) => (
              <FieldCard
                key={def.key}
                def={def}
                first={index === 0}
                last={index === draft.fields.length - 1}
                problems={problems.fields.get(def.key) ?? []}
                types={types}
                onChange={(next) =>
                  setFields((fields) =>
                    fields.map((field) => (field.key === def.key ? next : field)),
                  )
                }
                onMove={(offset) => setFields((fields) => moveField(fields, def.key, offset))}
                onRemove={() =>
                  setFields((fields) => fields.filter((field) => field.key !== def.key))
                }
              />
            ))}
          </ul>
        )}
        {draft.fields.length > 0 && (
          <p className="text-sm text-muted-foreground">{typesText.removeFieldHint}</p>
        )}
        <AddField
          onAdd={(label, kind) => setFields((fields) => [...fields, newField(label, kind, fields)])}
        />
      </Card>

      {type.system_kind === null && (
        <Card labelledBy="type-template">
          <CardTitle id="type-template">{blocksText.template}</CardTitle>
          <p className="text-muted-foreground">{blocksText.templateIntro}</p>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              disabled={proposeBlocks.isPending}
              onClick={() => void propose()}
            >
              <Sparkles aria-hidden="true" className="size-4" />
              {blocksText.proposeBlocks}
            </Button>
            <p role="status" className="text-sm font-bold text-muted-foreground">
              {proposeBlocks.isPending
                ? blocksText.proposing
                : proposeBlocks.isSuccess &&
                  (proposeBlocks.data.blocks.length > 0
                    ? blocksText.proposed(proposeBlocks.data.blocks.length)
                    : blocksText.noneProposed)}
            </p>
          </div>
          {proposeBlocks.isError && <Problem>{describeError(proposeBlocks.error)}</Problem>}
          <Suspense fallback={<Loading />}>
            <ContentEditor
              key={templateStart.version}
              entryId=""
              initialContent={templateStart.doc}
              onChange={(doc) => setDraft((current) => ({ ...current, template: templateOf(doc) }))}
            />
          </Suspense>
        </Card>
      )}

      <div className="sticky bottom-0 -mx-2 flex flex-wrap items-center gap-4 border-t-2 border-border bg-background/95 px-2 py-4">
        <Button disabled={!dirty || !valid || updateType.isPending} onClick={save}>
          {updateType.isPending ? common.saving : common.save}
        </Button>
        <p role="status" className="text-sm font-bold">
          {dirty ? (
            <span className="text-muted-foreground">{typesText.unsaved}</span>
          ) : (
            updateType.isSuccess && (
              <span className="text-accent-foreground">{typesText.saved}</span>
            )
          )}
        </p>
      </div>
      {updateType.isError && <Problem>{describeError(updateType.error)}</Problem>}

      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={typesText.deleteConfirmTitle(type.name)}
        body={typesText.deleteConfirmBody}
        confirmLabel={typesText.deleteConfirm}
        busy={deleteType.isPending}
        problem={deleteType.isError ? describeError(deleteType.error) : undefined}
        onConfirm={() => void remove()}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => {
          if (!open) blocker.reset?.();
        }}
        title={typesText.leaveTitle}
        body={typesText.leaveBody}
        confirmLabel={typesText.leave}
        cancelLabel={typesText.stay}
        onConfirm={() => blocker.proceed?.()}
      />
    </>
  );
}

function FieldCard({
  def,
  first,
  last,
  problems,
  types,
  onChange,
  onMove,
  onRemove,
}: {
  def: FieldDef;
  first: boolean;
  last: boolean;
  problems: string[];
  /** The types a link field can point to. */
  types: EntryType[];
  onChange: (def: FieldDef) => void;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
}) {
  const id = `field-${def.key}`;
  const label = def.label.trim() || fieldKindLabels[def.kind];

  return (
    <li className="flex flex-col gap-4 rounded-2xl border-2 border-border-strong p-5">
      <div className="flex flex-wrap items-end gap-3">
        <FormField label={typesText.fieldLabel} htmlFor={`${id}-label`} className="min-w-48 flex-1">
          <Input
            id={`${id}-label`}
            maxLength={60}
            value={def.label}
            onChange={(event) => onChange({ ...def, label: event.target.value })}
          />
        </FormField>
        <span
          title={typesText.kindFixed}
          className="mb-3 rounded-full border-2 border-border-strong px-3 py-1 text-[13px] font-extrabold text-sidebar-foreground"
        >
          {fieldKindLabels[def.kind]}
        </span>
      </div>

      <label className="flex items-center gap-3 font-bold">
        <Checkbox
          checked={def.required ?? false}
          onChange={(event) => onChange({ ...def, required: event.target.checked })}
        />
        {typesText.required}
      </label>

      {def.kind === 'number' && <NumberSettings id={id} def={def} onChange={onChange} />}
      {kindHasOptions(def.kind) && <OptionsEditor id={id} def={def} onChange={onChange} />}
      {def.kind === 'entry_ref' && (
        <FormField label={typesText.refType} htmlFor={`${id}-ref`} className="max-w-80">
          <NativeSelect
            id={`${id}-ref`}
            value={def.ref_type_id ?? ''}
            onChange={(event) => {
              const next: FieldDef = { ...def, ref_type_id: event.target.value };
              if (!next.ref_type_id) delete next.ref_type_id;
              onChange(next);
            }}
          >
            <option value="">{typesText.refAnyType}</option>
            {types
              .filter((candidate) => candidate.system_kind === null)
              .map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {typesText.refOfType(candidate.name)}
                </option>
              ))}
          </NativeSelect>
        </FormField>
      )}

      {problems.map((problem) => (
        <p key={problem} className="text-sm font-bold text-destructive">
          {problem}
        </p>
      ))}

      <div className="flex gap-1 self-end">
        <Button
          variant="ghost"
          size="icon"
          aria-label={typesText.moveUp(label)}
          disabled={first}
          onClick={() => onMove(-1)}
        >
          <ArrowUp aria-hidden="true" className="size-5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={typesText.moveDown(label)}
          disabled={last}
          onClick={() => onMove(1)}
        >
          <ArrowDown aria-hidden="true" className="size-5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={typesText.removeField(label)}
          onClick={onRemove}
        >
          <Trash2 aria-hidden="true" className="size-5" />
        </Button>
      </div>
    </li>
  );
}

function NumberSettings({
  id,
  def,
  onChange,
}: {
  id: string;
  def: FieldDef;
  onChange: (def: FieldDef) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <FormField label={typesText.unit} htmlFor={`${id}-unit`}>
        <Input
          id={`${id}-unit`}
          maxLength={20}
          placeholder={typesText.unitPlaceholder}
          value={def.unit ?? ''}
          onChange={(event) => onChange({ ...def, unit: event.target.value })}
        />
      </FormField>
      <FormField label={typesText.min} htmlFor={`${id}-min`}>
        <NumberInput
          id={`${id}-min`}
          value={def.min}
          onValueChange={(min) => onChange({ ...def, min })}
        />
      </FormField>
      <FormField label={typesText.max} htmlFor={`${id}-max`}>
        <NumberInput
          id={`${id}-max`}
          value={def.max}
          onValueChange={(max) => onChange({ ...def, max })}
        />
      </FormField>
    </div>
  );
}

function AddField({ onAdd }: { onAdd: (label: string, kind: FieldKind) => void }) {
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<FieldKind>('text');

  function add() {
    if (!label.trim()) return;
    onAdd(label, kind);
    setLabel('');
  }

  return (
    <div
      role="group"
      aria-labelledby="add-field-title"
      className="flex flex-col gap-3 rounded-2xl border-2 border-dashed border-border-strong p-5"
    >
      <p id="add-field-title" className="text-[15px] font-extrabold">
        {typesText.addFieldTitle}
      </p>
      <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
        <FormField label={typesText.fieldLabel} htmlFor="new-field-label">
          <Input
            id="new-field-label"
            maxLength={60}
            placeholder={typesText.fieldLabelPlaceholder}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                add();
              }
            }}
          />
        </FormField>
        <FormField label={typesText.fieldKind} htmlFor="new-field-kind">
          <NativeSelect
            id="new-field-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as FieldKind)}
          >
            {TYPE_EDITOR_FIELD_KINDS.map((option) => (
              <option key={option} value={option}>
                {fieldKindLabels[option]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </div>
      <Button variant="outline" className="self-start" disabled={!label.trim()} onClick={add}>
        {typesText.add}
      </Button>
    </div>
  );
}
