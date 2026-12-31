import {
  type Block,
  BLOCK_KINDS,
  BLOCK_LIMITS,
  type BlockKind,
  keyFromLabel,
  kindHasOptions,
  normalizeWords,
  TYPE_EDITOR_FIELD_KINDS,
  WEB_FILLABLE_KINDS,
  type EntryType,
  type FieldDef,
  type FieldKind,
} from '@damdipedia/shared';
import { ArrowDown, ArrowUp, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useBlocker, useLocation, useNavigate, useParams } from 'react-router';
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
import { BlockDialog } from '@/blocks/BlockDialog';
import { blockDetail, blockName, starterBlock } from '@/blocks/starter';
import { useDeleteType, useTypeContents, useTypes, useUpdateType } from '@/data/queries';
import { blocksText } from '@/texts/blocks';
import { common } from '@/texts/common';
import { describeError } from '@/texts/errors';
import { blockKindChoices, fieldKindLabels, typesText } from '@/texts/types';
import {
  cleanDraft,
  draftBlocks,
  draftOf,
  draftProblems,
  isValidDraft,
  moveAt,
  moveField,
  newField,
  sameDraft,
  type TypeDraft,
  type TypeEditorState,
  withBlocks,
} from '@/type-editor/draft';
import { OptionsEditor } from '@/type-editor/OptionsEditor';

/** What "Ajouter" adds: a field of a kind, or a block (`bloc:table`…). */
type AddChoice = FieldKind | `bloc:${BlockKind}`;

/** A block added in the type editor: its settings, nothing filled in. */
function blankBlock(kind: BlockKind, title: string): Block {
  const block = starterBlock(kind);
  switch (block.kind) {
    case 'table':
      return { ...block, config: { ...block.config, title }, data: { rows: [] } };
    case 'sections':
      return { ...block, config: { ...block.config, title }, data: { sections: [] } };
    case 'steps':
      return { ...block, config: { ...block.config, title }, data: { steps: [] } };
    case 'grid':
    case 'notation':
      return { ...block, config: { ...block.config, title } } as Block;
  }
}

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
  const location = useLocation();
  const fromSpace = (location.state as TypeEditorState | null)?.fromSpace;
  const back = fromSpace
    ? { to: `/espaces/${fromSpace.id}/reglages`, label: typesText.backToSpace(fromSpace.name) }
    : { to: '/reglages/types', label: typesText.back };
  const updateType = useUpdateType();
  const deleteType = useDeleteType();
  const [draft, setDraft] = useState<TypeDraft>(() => draftOf(type));
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const proposeContents = useTypeContents();
  const custom = type.system_kind === null;
  const blocks = draftBlocks(draft);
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

  function setBlocks(update: (blocks: Block[]) => Block[]) {
    setDraft((current) => ({
      ...current,
      template: withBlocks(current.template, update(draftBlocks(current))),
    }));
  }

  function add(label: string, choice: AddChoice) {
    if (choice.startsWith('bloc:')) {
      const kind = choice.slice('bloc:'.length) as BlockKind;
      setBlocks((list) => [...list, blankBlock(kind, label.trim())]);
    } else {
      setFields((fields) => [...fields, newField(label, choice as FieldKind, fields)]);
    }
  }

  function save() {
    const cleaned = cleanDraft(draft);
    updateType.mutate(
      { id: type.id, patch: cleaned },
      { onSuccess: (saved) => setDraft(draftOf(saved)) },
    );
  }

  async function propose() {
    let found;
    try {
      found = await proposeContents.mutateAsync(type.id);
    } catch {
      // Shown under the button from the mutation state.
      return;
    }
    const { fields: newFields, blocks: newBlocks } = found;
    setDraft((current) => {
      const fields = [...current.fields];
      for (const def of newFields) {
        const label = normalizeWords(def.label);
        if (fields.some((field) => normalizeWords(field.label) === label)) continue;
        const keys = fields.map((field) => field.key);
        fields.push(keys.includes(def.key) ? { ...def, key: keyFromLabel(def.label, keys) } : def);
      }
      const template =
        newBlocks.length > 0
          ? withBlocks(current.template, [...draftBlocks(current), ...newBlocks])
          : current.template;
      return { ...current, fields, template };
    });
  }

  async function remove() {
    try {
      await deleteType.mutateAsync(type.id);
      leaving.current = true;
      setConfirmingDelete(false);
      await navigate(back.to, { replace: true });
    } catch {
      // Shown in the dialog from the mutation state.
    }
  }

  return (
    <>
      <BackLink to={back.to}>{back.label}</BackLink>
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
        {type.app !== null && (
          <p className="text-muted-foreground">{typesText.appType(type.app)}</p>
        )}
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

      <Card labelledBy="type-contents">
        <CardTitle id="type-contents">{typesText.contents}</CardTitle>
        <p className="text-muted-foreground">{typesText.contentsIntro}</p>
        {custom && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                disabled={proposeContents.isPending}
                onClick={() => void propose()}
              >
                <Sparkles aria-hidden="true" className="size-4" />
                {typesText.propose}
              </Button>
              <p role="status" className="text-sm font-bold text-muted-foreground">
                {proposeContents.isPending
                  ? typesText.proposing
                  : proposeContents.isSuccess &&
                    (proposeContents.data.fields.length + proposeContents.data.blocks.length > 0
                      ? typesText.proposed(
                          proposeContents.data.fields.length + proposeContents.data.blocks.length,
                        )
                      : typesText.noneProposed)}
              </p>
            </div>
            {proposeContents.isError && <Problem>{describeError(proposeContents.error)}</Problem>}
          </>
        )}
        {draft.fields.length + blocks.length === 0 ? (
          <p className="text-muted-foreground">{typesText.noContents}</p>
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
            {blocks.map((block, index) => (
              <BlockCard
                // Blocks have no id: their place is theirs in the template.
                key={index}
                id={`block-${index}`}
                block={block}
                first={index === 0}
                last={index === blocks.length - 1}
                onChange={(next) =>
                  setBlocks((list) => list.map((item, at) => (at === index ? next : item)))
                }
                onMove={(offset) => setBlocks((list) => moveAt(list, index, offset))}
                onRemove={() => setBlocks((list) => list.filter((_, at) => at !== index))}
              />
            ))}
          </ul>
        )}
        {draft.fields.length + blocks.length > 0 && (
          <p className="text-sm text-muted-foreground">{typesText.removeFieldHint}</p>
        )}
        <AddField withBlocks={custom || type.app !== null} onAdd={add} />
      </Card>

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
      {WEB_FILLABLE_KINDS.includes(def.kind) && (
        <label className="flex items-center gap-3 font-bold">
          <Checkbox
            checked={def.web_fillable ?? false}
            onChange={(event) => onChange({ ...def, web_fillable: event.target.checked })}
          />
          {typesText.webFillable}
        </label>
      )}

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

/** A block of the template: its name and kind, its settings in the window of the block. */
function BlockCard({
  id,
  block,
  first,
  last,
  onChange,
  onMove,
  onRemove,
}: {
  id: string;
  block: Block;
  first: boolean;
  last: boolean;
  onChange: (block: Block) => void;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const label = blockName(block);
  const detail = blockDetail(block);

  return (
    <li className="flex flex-col gap-4 rounded-2xl border-2 border-border-strong p-5">
      <div className="flex flex-wrap items-end gap-3">
        <FormField label={typesText.fieldLabel} htmlFor={`${id}-title`} className="min-w-48 flex-1">
          <Input
            id={`${id}-title`}
            maxLength={BLOCK_LIMITS.title}
            value={block.config.title}
            onChange={(event) =>
              onChange({
                ...block,
                config: { ...block.config, title: event.target.value },
              } as Block)
            }
          />
        </FormField>
        <span className="mb-3 rounded-full border-2 border-border-strong px-3 py-1 text-[13px] font-extrabold text-sidebar-foreground">
          {blocksText.kinds[block.kind]}
        </span>
      </div>
      {detail && <p className="text-sm text-muted-foreground">{detail}</p>}

      <div className="flex flex-wrap items-center gap-1 self-end">
        <Button
          variant="outline"
          aria-label={typesText.settingsOf(label)}
          onClick={() => setOpen(true)}
        >
          {typesText.settings}
        </Button>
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
      <BlockDialog
        open={open}
        onOpenChange={setOpen}
        block={block}
        settingsOpen
        onSave={(next) => {
          onChange(next);
          setOpen(false);
        }}
      />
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

function AddField({
  withBlocks,
  onAdd,
}: {
  /** Whether blocks may be added: not to the types of the system. */
  withBlocks: boolean;
  onAdd: (label: string, choice: AddChoice) => void;
}) {
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<AddChoice>('text');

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
            onChange={(event) => setKind(event.target.value as AddChoice)}
          >
            {TYPE_EDITOR_FIELD_KINDS.map((option) => (
              <option key={option} value={option}>
                {fieldKindLabels[option]}
              </option>
            ))}
            {withBlocks &&
              BLOCK_KINDS.map((option) => (
                <option key={option} value={`bloc:${option}`}>
                  {blockKindChoices[option]}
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
