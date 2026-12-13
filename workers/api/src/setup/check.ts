import {
  EDITABLE_FIELD_KINDS,
  isTypeIconName,
  keyFromLabel,
  kindHasOptions,
  normalizeWords,
  SETUP_LIMITS,
  setupProposalSchema,
  type FieldDef,
  type FieldKind,
  type FieldOption,
  type ProposedType,
  type ReusedType,
  type SetupProposal,
  type SetupProposalAnswer,
  type SetupQuestion,
  type SetupQuestionsAnswer,
  type SetupQuestionsResponse,
} from '@damdipedia/shared';
import type { ContextType } from '../librarian/store';

/**
 * Checks what the AI answers when a space is created (spec 6.2). What does not hold is dropped: a
 * kind or an icon the app does not know, a choice without choices, a field every entry already
 * has (its title, its content), a repeat. Keys are made as the type editor makes them, and a type
 * the user already has is used again instead of being created twice.
 */

const MAX_LENGTH = {
  question: 200,
  example: 60,
  name: 60,
  label: 60,
  option: 60,
  unit: 20,
  reason: 300,
} as const;

/** Labels of what every entry already has: a title and a free content (spec 5). */
const BUILT_IN_LABELS: ReadonlySet<string> = new Set([
  'titre',
  'title',
  'nom',
  'name',
  'notes',
  'contenu',
  'description',
]);

function shortText(text: string | null, length: number): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().slice(0, length).trim();
}

/** Short texts, each once (accents and case aside), at most `limit` of them. */
function uniqueTexts(texts: readonly string[], length: number, limit: number): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const text of texts) {
    const short = shortText(text, length);
    const key = normalizeWords(short);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    kept.push(short);
    if (kept.length >= limit) break;
  }
  return kept;
}

export function checkQuestions(answer: SetupQuestionsAnswer): SetupQuestionsResponse {
  const seen = new Set<string>();
  const questions: SetupQuestion[] = [];
  for (const item of answer.questions) {
    const text = shortText(item.question, MAX_LENGTH.question);
    const key = normalizeWords(text);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    questions.push({
      text,
      examples: uniqueTexts(item.examples, MAX_LENGTH.example, SETUP_LIMITS.examples),
    });
    if (questions.length >= SETUP_LIMITS.questions) break;
  }
  if (questions.length === 0) throw new Error('No question');
  return { questions };
}

function editableKind(kind: string): FieldKind | undefined {
  const wanted = kind.trim();
  return EDITABLE_FIELD_KINDS.find((candidate) => candidate === wanted);
}

function finite(value: number | null): number | undefined {
  return value !== null && Number.isFinite(value) ? value : undefined;
}

function checkOptions(labels: readonly string[]): FieldOption[] {
  const options: FieldOption[] = [];
  for (const label of uniqueTexts(labels, MAX_LENGTH.option, SETUP_LIMITS.options)) {
    const value = keyFromLabel(
      label,
      options.map((option) => option.value),
      'choix',
    );
    options.push({ value, label });
  }
  return options;
}

type WrittenField = SetupProposalAnswer['types'][number]['fields'][number];

function checkFields(written: readonly WrittenField[]): FieldDef[] {
  const defs: FieldDef[] = [];
  const labels = new Set<string>();
  for (const item of written) {
    const label = shortText(item.label, MAX_LENGTH.label);
    const labelKey = normalizeWords(label);
    const kind = editableKind(item.kind);
    if (!kind || labelKey === '' || labels.has(labelKey) || BUILT_IN_LABELS.has(labelKey)) {
      continue;
    }
    const def: FieldDef = {
      key: keyFromLabel(
        label,
        defs.map((field) => field.key),
      ),
      label,
      kind,
    };
    if (kindHasOptions(kind)) {
      const options = checkOptions(item.options);
      // A choice without choices is of no use.
      if (options.length === 0) continue;
      def.options = options;
    } else if (kind === 'number') {
      const unit = shortText(item.unit, MAX_LENGTH.unit);
      if (unit) def.unit = unit;
      const min = finite(item.min);
      const max = finite(item.max);
      // Bounds the wrong way round say nothing: both are dropped.
      if (min === undefined || max === undefined || min <= max) {
        if (min !== undefined) def.min = min;
        if (max !== undefined) def.max = max;
      }
    }
    labels.add(labelKey);
    defs.push(def);
    if (defs.length >= SETUP_LIMITS.fields) break;
  }
  return defs;
}

export interface CheckProposalInput {
  answer: SetupProposalAnswer;
  /** The user's own types, as the AI read them. */
  types: ContextType[];
  /** The references the AI read them by ("t1"), and their ids. */
  refs: ReadonlyMap<string, string>;
}

export function checkProposal({ answer, types, refs }: CheckProposalInput): SetupProposal {
  const typeByName = new Map(types.map((type) => [normalizeWords(type.name), type]));
  const known = new Set(types.map((type) => type.id));

  const reuse: ReusedType[] = [];
  const addReuse = (typeId: string, reason: string) => {
    if (!known.has(typeId) || reuse.some((item) => item.type_id === typeId)) return;
    if (reuse.length >= SETUP_LIMITS.types) return;
    reuse.push({ type_id: typeId, reason: shortText(reason, MAX_LENGTH.reason) });
  };
  for (const item of answer.reuse) {
    const typeId = refs.get(item.type.trim());
    if (typeId) addReuse(typeId, item.reason);
  }

  const created: ProposedType[] = [];
  const names = new Set<string>();
  for (const item of answer.types) {
    const name = shortText(item.name, MAX_LENGTH.name);
    const key = normalizeWords(name);
    if (key === '') continue;
    // A type the user already has is used again, never created twice.
    const existing = typeByName.get(key);
    if (existing) {
      addReuse(existing.id, item.reason);
      continue;
    }
    if (names.has(key) || created.length >= SETUP_LIMITS.types) continue;
    names.add(key);
    const icon = item.icon.trim();
    created.push({
      name,
      icon: isTypeIconName(icon) ? icon : null,
      fields: checkFields(item.fields),
      reason: shortText(item.reason, MAX_LENGTH.reason),
    });
  }

  // The same rules as any type the app saves: valid definitions, keys used once.
  return setupProposalSchema.parse({ types: created, reuse });
}
