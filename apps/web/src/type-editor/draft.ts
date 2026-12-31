import {
  type Block,
  BLOCK_NODE,
  blockNode,
  docBlocks,
  docToText,
  type DocNode,
  fieldDefsSchema,
  kindHasOptions,
  keyFromLabel,
  type EntryType,
  type FieldDef,
  type FieldKind,
} from '@damdipedia/shared';
import { DEFAULT_TYPE_ICON } from '@/lib/type-icons';
import { typesText } from '@/texts/types';

/** Opened from a space's settings: « Retour » leads back there. */
export interface TypeEditorState {
  fromSpace?: { id: string; name: string };
}

/** What the type editor changes before "Enregistrer". */
export interface TypeDraft {
  name: string;
  icon: string;
  fields: FieldDef[];
  /** The template of its entries (spec 10.4): null for none. */
  template?: DocNode | null;
}

export function draftOf(type: EntryType): TypeDraft {
  return {
    name: type.name,
    icon: type.icon ?? DEFAULT_TYPE_ICON,
    fields: type.fields,
    template: type.template,
  };
}

/** The blocks of a draft's template, in their order. */
export function draftBlocks(draft: TypeDraft): Block[] {
  return docBlocks(draft.template);
}

/**
 * The template with these blocks: the blocks first, then what else it held with words in it (a
 * template written before the type editor listed its blocks), then a paragraph to write in.
 * None when it holds neither a block nor a word.
 */
export function withBlocks(
  template: DocNode | null | undefined,
  blocks: readonly Block[],
): DocNode | null {
  const others = (template?.content ?? []).filter(
    (node) => node.type !== BLOCK_NODE && docToText({ type: 'doc', content: [node] }) !== '',
  );
  if (blocks.length === 0 && others.length === 0) return null;
  return { type: 'doc', content: [...blocks.map(blockNode), ...others, { type: 'paragraph' }] };
}

/** The list with the item at `index` moved by `offset`. */
export function moveAt<T>(list: readonly T[], index: number, offset: -1 | 1): T[] {
  const other = index + offset;
  if (other < 0 || other >= list.length) return [...list];
  const next = [...list];
  [next[index], next[other]] = [next[other] as T, next[index] as T];
  return next;
}

/** Same properties in the same order, without empty ones: drafts compare as JSON. */
function cleanField(def: FieldDef): FieldDef {
  const clean: FieldDef = { key: def.key, label: def.label.trim(), kind: def.kind };
  if (def.options) {
    clean.options = def.options.map((option) => ({
      value: option.value,
      label: option.label.trim(),
    }));
  }
  const unit = def.unit?.trim();
  if (unit) clean.unit = unit;
  if (def.min !== undefined) clean.min = def.min;
  if (def.max !== undefined) clean.max = def.max;
  if (def.required) clean.required = true;
  if (def.web_fillable) clean.web_fillable = true;
  if (def.ref_type_id) clean.ref_type_id = def.ref_type_id;
  return clean;
}

export function cleanDraft(draft: TypeDraft): TypeDraft {
  const clean: TypeDraft = {
    name: draft.name.trim(),
    icon: draft.icon,
    fields: draft.fields.map(cleanField),
  };
  if (draft.template !== undefined) clean.template = draft.template;
  return clean;
}

export function sameDraft(a: TypeDraft, b: TypeDraft): boolean {
  return JSON.stringify(cleanDraft(a)) === JSON.stringify(cleanDraft(b));
}

export interface DraftProblems {
  name?: string;
  /** Problems by field key. */
  fields: Map<string, string[]>;
}

export function draftProblems(draft: TypeDraft): DraftProblems {
  const problems: DraftProblems = { fields: new Map() };
  if (!draft.name.trim()) problems.name = typesText.problems.name;
  for (const def of draft.fields) {
    const list: string[] = [];
    if (!def.label.trim()) list.push(typesText.problems.label);
    const labels = (def.options ?? []).map((option) => option.label.trim().toLowerCase());
    if (labels.some((label) => label === '')) list.push(typesText.problems.option);
    if (new Set(labels).size !== labels.length) list.push(typesText.problems.duplicateOption);
    if (def.min !== undefined && def.max !== undefined && def.min > def.max) {
      list.push(typesText.problems.bounds);
    }
    if (list.length > 0) problems.fields.set(def.key, list);
  }
  return problems;
}

export function isValidDraft(draft: TypeDraft): boolean {
  const problems = draftProblems(draft);
  return (
    problems.name === undefined &&
    problems.fields.size === 0 &&
    fieldDefsSchema.safeParse(cleanDraft(draft).fields).success
  );
}

export function newField(label: string, kind: FieldKind, fields: FieldDef[]): FieldDef {
  const def: FieldDef = {
    key: keyFromLabel(
      label,
      fields.map((field) => field.key),
    ),
    label: label.trim(),
    kind,
  };
  if (kindHasOptions(kind)) def.options = [];
  return def;
}

export function withOption(def: FieldDef, label: string): FieldDef {
  const options = def.options ?? [];
  const value = keyFromLabel(
    label,
    options.map((option) => option.value),
    'choix',
  );
  return { ...def, options: [...options, { value, label: label.trim() }] };
}

export function moveField(fields: FieldDef[], key: string, offset: -1 | 1): FieldDef[] {
  const from = fields.findIndex((def) => def.key === key);
  const to = from + offset;
  if (from < 0 || to < 0 || to >= fields.length) return fields;
  const next = [...fields];
  const [moved] = next.splice(from, 1);
  if (moved) next.splice(to, 0, moved);
  return next;
}
