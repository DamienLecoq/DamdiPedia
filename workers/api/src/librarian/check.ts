import {
  docToText,
  fieldDefSchema,
  fieldValueFromText,
  keyFromLabel,
  MAX_NEW_FIELDS,
  normalizeWords,
  readFieldValue,
  textToDoc,
  type FieldDef,
  type FieldValue,
  type LibrarianAnswer,
  type ProposalInput,
  type ProposalPreview,
  type ProposalRef,
  type SessionInput,
} from '@damdipedia/shared';
import {
  librarianFields,
  localDate,
  NEW_FIELD_KINDS,
  type LibrarianContext,
  type PromptRefs,
} from './context';
import type { ContextEntry, ContextSkill, ContextType } from './store';

/**
 * Checks the AI's answer (spec 8.5, step 3). What does not hold is dropped, never stored: an
 * unknown reference, a field the type does not have, a value that does not fit its field. An entry
 * that already exists is changed, never created twice. A thing to know checked makes its session
 * evidence for its skill, even if the AI forgot it.
 */

/** At most this many entries created or changed for one capture: the review stays short. */
export const MAX_ENTRY_OPERATIONS = 10;
const MAX_LINKS = 15;
const MAX_DURATION_MIN = 24 * 60;
/** Skills the session proves, things to know it checks, difficulties it keeps (spec 6.7). */
const MAX_EVIDENCE = 6;
const MAX_CHECKS = 20;
const MAX_DIFFICULTIES = 3;

export interface CheckInput {
  answer: LibrarianAnswer;
  context: LibrarianContext;
  refs: PromptRefs;
  /**
   * Entries found after the answer, by the titles of the entries it creates: one of them may
   * already exist without having been in the context.
   */
  moreEntries?: ContextEntry[];
  /** Fields the user refused to add before: they are not proposed again. */
  refusedFields?: Array<{ type_id: string; label: string }>;
  newId: () => string;
}

export interface CheckedFiling {
  session: SessionInput;
  proposals: ProposalInput[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function isRealDay(day: string): boolean {
  if (!DAY.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

function sessionDay(answerDate: string, now: string): string {
  const today = localDate(now);
  const day = answerDate.trim();
  // A session told today cannot be in the future.
  return isRealDay(day) && day <= today ? day : today;
}

function sessionDuration(minutes: number | null): number | null {
  if (minutes === null || !Number.isFinite(minutes)) return null;
  const rounded = Math.round(minutes);
  return rounded > 0 && rounded <= MAX_DURATION_MIN ? rounded : null;
}

function quoteKey(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[«»“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The quote, if the capture really says it: the AI cannot make up the words it cites. */
export function checkedQuote(quote: string, rawText: string): string | null {
  const trimmed = quote.trim().replace(/^["«“\s]+|["»”\s]+$/g, '');
  const key = quoteKey(trimmed);
  if (key === '' || !quoteKey(rawText).includes(key)) return null;
  return trimmed.slice(0, 500);
}

function shortText(text: string | null, length: number): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().slice(0, length);
}

function sameValue(a: FieldValue | undefined, b: FieldValue | undefined): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value) => b.includes(value));
  }
  return a === b;
}

/** What a link to an entry may point to: the entries given, by their reference. */
interface LinkTargets {
  refs: PromptRefs;
  entries: ReadonlyMap<string, ContextEntry>;
  /** The entry changed, which cannot point to itself. */
  self: string | null;
}

/**
 * A link to an entry (entry_ref): the reference of an entry given, of the type the field asks for.
 * A reference the AI made up, or to an entry of another type, is dropped (spec 8.5).
 */
function linkValue(def: FieldDef, text: string, targets: LinkTargets): string | undefined {
  const id = targets.refs.entries.get(text.trim());
  const entry = id ? targets.entries.get(id) : undefined;
  if (!entry || entry.id === targets.self) return undefined;
  if (def.ref_type_id && entry.type_id !== def.ref_type_id) return undefined;
  return entry.id;
}

/** Field values the AI wrote, read against the type: unknown keys and misfits are dropped. */
function readValues(
  type: ContextType,
  written: LibrarianAnswer['operations'][number]['fields'],
  targets: LinkTargets,
): Map<string, { def: FieldDef; value: FieldValue }> {
  const defs = new Map(librarianFields(type.fields).map((def) => [def.key, def]));
  const values = new Map<string, { def: FieldDef; value: FieldValue }>();
  for (const { key, value } of written) {
    const def = defs.get(key.trim());
    if (!def) continue;
    const read =
      def.kind === 'entry_ref' ? linkValue(def, value, targets) : fieldValueFromText(def, value);
    if (read !== undefined) values.set(def.key, { def, value: read });
  }
  return values;
}

/** The titles of the entries the links of a proposal point to, for its review. */
function linkTitles(
  values: Iterable<{ def: FieldDef; value: FieldValue | undefined }>,
  entries: ReadonlyMap<string, ContextEntry>,
): Record<string, string> | undefined {
  const titles: Record<string, string> = {};
  for (const { def, value } of values) {
    if (def.kind !== 'entry_ref' || typeof value !== 'string') continue;
    const entry = entries.get(value);
    if (entry) titles[value] = entry.title;
  }
  return Object.keys(titles).length > 0 ? titles : undefined;
}

function withTitles(titles: Record<string, string> | undefined): Pick<ProposalPreview, 'titles'> {
  return titles ? { titles } : {};
}

function emptyPreview(title: string, typeName: string | null): ProposalPreview {
  return { title, type_name: typeName, fields: [], before: {}, note: null };
}

/** A pending change to an existing entry, merged when the AI changes the same entry twice. */
interface EntryUpdate {
  entry: ContextEntry;
  type: ContextType;
  values: Map<string, { def: FieldDef; value: FieldValue }>;
  reason: string;
  quote: string | null;
}

export function checkAnswer({
  answer,
  context,
  refs,
  moreEntries = [],
  refusedFields = [],
  newId,
}: CheckInput): CheckedFiling {
  const typesById = new Map(context.types.map((type) => [type.id, type]));
  const entriesById = new Map<string, ContextEntry>();
  for (const entry of [...context.entries, ...moreEntries]) {
    if (typesById.has(entry.type_id)) entriesById.set(entry.id, entry);
  }
  const entryByTitle = (typeId: string, title: string) => {
    const key = normalizeWords(title);
    return [...entriesById.values()].find(
      (entry) => entry.type_id === typeId && normalizeWords(entry.title) === key,
    );
  };

  // The session ------------------------------------------------------------------------------
  const spaceIds = new Set(context.spaces.map((space) => space.id));
  const answeredSpace = refs.spaces.get(answer.session.space.trim());
  const hint = context.spaceHint && spaceIds.has(context.spaceHint) ? context.spaceHint : null;
  const spaceId =
    answeredSpace ?? hint ?? (context.spaces.length === 1 ? context.spaces[0]?.id : null);
  if (!spaceId) throw new Error('No space for the session');

  const summary = answer.session.summary.trim() || context.rawText;
  const content = textToDoc(summary);
  const difficulties = uniqueLines(answer.session.difficulties, 120, MAX_DIFFICULTIES);
  const session: SessionInput = {
    space_id: spaceId,
    date: sessionDay(answer.session.date, context.now),
    duration_min: sessionDuration(answer.session.duration_min),
    content,
    content_text: docToText(content),
    difficulties: difficulties.length > 0 ? difficulties.join('\n') : null,
  };

  // Entries created and changed --------------------------------------------------------------
  const updates = new Map<string, EntryUpdate>();
  const creates: ProposalInput[] = [];
  const createdTitles = new Set<string>();
  /** What the references of new entries ("n1") stand for. */
  const newRefs = new Map<string, ProposalRef>();
  const order: Array<{ kind: 'update'; entryId: string } | { kind: 'create'; index: number }> = [];

  const addUpdate = (
    entry: ContextEntry,
    values: EntryUpdate['values'],
    reason: string,
    quote: string | null,
  ) => {
    const type = typesById.get(entry.type_id);
    if (!type) return;
    const existing = updates.get(entry.id);
    if (existing) {
      for (const [key, value] of values) existing.values.set(key, value);
      return;
    }
    if (order.length >= MAX_ENTRY_OPERATIONS) return;
    updates.set(entry.id, { entry, type, values, reason, quote });
    order.push({ kind: 'update', entryId: entry.id });
  };

  for (const operation of answer.operations) {
    const reason = shortText(operation.reason, 300);
    const quote = checkedQuote(operation.quote, context.rawText);

    if (operation.op === 'update_entry') {
      const entryId = refs.entries.get(operation.entry?.trim() ?? '');
      const entry = entryId ? entriesById.get(entryId) : undefined;
      const type = entry ? typesById.get(entry.type_id) : undefined;
      if (!entry || !type) continue;
      const targets = { refs, entries: entriesById, self: entry.id };
      addUpdate(entry, readValues(type, operation.fields, targets), reason, quote);
      continue;
    }

    const typeId = refs.types.get(operation.type?.trim() ?? '');
    const type = typeId ? typesById.get(typeId) : undefined;
    const title = shortText(operation.title, 200);
    if (!type || title === '') continue;
    const newRef = operation.new_ref?.trim() ?? '';

    // An entry that already exists is changed, not created again.
    const existing = entryByTitle(type.id, title);
    const values = readValues(type, operation.fields, {
      refs,
      entries: entriesById,
      self: existing?.id ?? null,
    });
    if (existing) {
      addUpdate(existing, values, reason, quote);
      if (newRef && !newRefs.has(newRef)) newRefs.set(newRef, { entry_id: existing.id });
      continue;
    }
    const titleKey = `${type.id}:${normalizeWords(title)}`;
    if (createdTitles.has(titleKey) || order.length >= MAX_ENTRY_OPERATIONS) continue;
    createdTitles.add(titleKey);

    // Filed where the session is, when the type is used there; else where the type is used.
    const spaces = type.space_ids.includes(spaceId)
      ? [spaceId]
      : type.space_ids.filter((id) => spaceIds.has(id)).slice(0, 1);
    const note = shortText(operation.note, 500);
    const noteDoc = note ? textToDoc(note) : null;
    const id = newId();
    const fields = Object.fromEntries([...values].map(([key, { value }]) => [key, value]));
    creates.push({
      id,
      op: 'create_entry',
      target_entry_id: null,
      payload: {
        type_id: type.id,
        space_ids: spaces.length > 0 ? spaces : [spaceId],
        title,
        fields,
        ...(noteDoc ? { content: noteDoc, content_text: docToText(noteDoc) } : {}),
      },
      preview: {
        title,
        type_name: type.name,
        fields: [...values.values()].map(({ def }) => def),
        before: {},
        note: note || null,
        ...withTitles(linkTitles(values.values(), entriesById)),
      },
      reason,
      quote,
    });
    if (newRef && !newRefs.has(newRef)) newRefs.set(newRef, { proposal_id: id });
    order.push({ kind: 'create', index: creates.length - 1 });
  }

  const proposals: ProposalInput[] = [];
  for (const step of order) {
    if (step.kind === 'create') {
      const create = creates[step.index];
      if (create) proposals.push(create);
      continue;
    }
    const update = updates.get(step.entryId);
    if (!update) continue;
    const changed = [...update.values].filter(
      ([key, { def, value }]) => !sameValue(readFieldValue(def, update.entry.fields[key]), value),
    );
    if (changed.length === 0) continue;
    const before: Record<string, unknown> = {};
    const shown: Array<{ def: FieldDef; value: FieldValue | undefined }> = [];
    for (const [key, { def, value }] of changed) {
      const current = readFieldValue(def, update.entry.fields[key]);
      if (current !== undefined) before[key] = current;
      shown.push({ def, value }, { def, value: current });
    }
    proposals.push({
      id: newId(),
      op: 'update_entry',
      target_entry_id: update.entry.id,
      payload: { fields: Object.fromEntries(changed.map(([key, { value }]) => [key, value])) },
      preview: {
        title: update.entry.title,
        type_name: update.type.name,
        fields: changed.map(([, { def }]) => def),
        before,
        note: null,
        ...withTitles(linkTitles(shown, entriesById)),
      },
      reason: update.reason,
      quote: update.quote,
    });
  }

  // Links: the session mentions what it talks about, and every entry created or changed ---------
  const linked = new Set<string>();
  const links: ProposalInput[] = [];
  const addLink = (to: ProposalRef) => {
    const key =
      'entry_id' in to ? `e:${to.entry_id}` : 'proposal_id' in to ? `p:${to.proposal_id}` : '';
    if (key === '' || linked.has(key) || links.length >= MAX_LINKS) return;
    let preview: ProposalPreview;
    let target: string | null = null;
    if ('entry_id' in to) {
      const entry = entriesById.get(to.entry_id);
      if (!entry) return;
      target = entry.id;
      preview = emptyPreview(entry.title, typesById.get(entry.type_id)?.name ?? null);
    } else if ('proposal_id' in to) {
      const create = creates.find((candidate) => candidate.id === to.proposal_id);
      if (!create || !proposals.includes(create)) return;
      preview = emptyPreview(create.preview.title, create.preview.type_name);
    } else {
      return;
    }
    linked.add(key);
    links.push({
      id: newId(),
      op: 'link',
      target_entry_id: target,
      payload: { from: { session: true }, to, kind: 'mentions' },
      preview,
      reason: '',
      quote: null,
    });
  };

  for (const mention of answer.session.mentions) {
    const ref = mention.trim();
    const entryId = refs.entries.get(ref);
    if (entryId) addLink({ entry_id: entryId });
    const created = newRefs.get(ref);
    if (created) addLink(created);
  }
  for (const proposal of proposals) {
    if (proposal.op === 'update_entry' && proposal.target_entry_id) {
      addLink({ entry_id: proposal.target_entry_id });
    } else if (proposal.op === 'create_entry') {
      addLink({ proposal_id: proposal.id });
    }
  }

  const newFields = checkNewFields(answer.new_fields, {
    types: context.types,
    refs,
    rawText: context.rawText,
    refused: refusedFields,
    newId,
  });
  const skillProposals = checkSkillWork(answer, {
    skills: context.skills,
    refs,
    rawText: context.rawText,
    newId,
  });
  return { session, proposals: [...proposals, ...newFields, ...skillProposals, ...links] };
}

/** Short texts, each once (accents and case aside), at most `limit` of them. */
function uniqueLines(texts: readonly string[], length: number, limit: number): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const text of texts) {
    const line = shortText(text, length);
    const key = normalizeWords(line);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    kept.push(line);
    if (kept.length >= limit) break;
  }
  return kept;
}

/**
 * Evidence for the skills the session shows worked on, and the things to know it says acquired
 * (spec 6.4, annex A1): known references only, each skill and each thing to know once. A thing to
 * know checked brings the evidence of its skill, written or not. Always to validate unless the
 * user lets links go alone (spec 8.4).
 */
function checkSkillWork(
  answer: LibrarianAnswer,
  input: {
    skills: readonly ContextSkill[];
    refs: PromptRefs;
    rawText: string;
    newId: () => string;
  },
): ProposalInput[] {
  const skillsById = new Map(input.skills.map((skill) => [skill.id, skill]));
  const itemsById = new Map(
    input.skills.flatMap((skill) => skill.items.map((item) => [item.id, { item, skill }] as const)),
  );

  const evidence: ProposalInput[] = [];
  const proven = new Set<string>();
  const addEvidence = (
    skill: ContextSkill,
    note: string | null,
    reason: string,
    quote: string | null,
  ) => {
    if (proven.has(skill.id) || evidence.length >= MAX_EVIDENCE) return;
    proven.add(skill.id);
    evidence.push({
      id: input.newId(),
      op: 'add_evidence',
      target_entry_id: skill.id,
      payload: { skill_id: skill.id, note },
      preview: { title: skill.title, type_name: null, fields: [], before: {}, note },
      reason,
      quote,
    });
  };

  for (const written of answer.evidence) {
    const id = input.refs.skills.get(written.skill.trim());
    const skill = id ? skillsById.get(id) : undefined;
    if (!skill) continue;
    const note = shortText(written.note, 200);
    addEvidence(
      skill,
      note || null,
      shortText(written.reason, 300),
      checkedQuote(written.quote, input.rawText),
    );
  }

  const checks: ProposalInput[] = [];
  const checked = new Set<string>();
  for (const written of answer.checks) {
    if (checks.length >= MAX_CHECKS) break;
    const id = input.refs.items.get(written.item.trim());
    const found = id ? itemsById.get(id) : undefined;
    if (!found || checked.has(found.item.id)) continue;
    checked.add(found.item.id);
    const reason = shortText(written.reason, 300);
    const quote = checkedQuote(written.quote, input.rawText);
    // The session proves the thing to know: it is evidence for its skill too.
    addEvidence(found.skill, null, reason, quote);
    checks.push({
      id: input.newId(),
      op: 'check_item',
      target_entry_id: found.skill.id,
      payload: { item_id: found.item.id, skill_id: found.skill.id },
      preview: {
        title: found.skill.title,
        type_name: null,
        fields: [],
        before: {},
        note: null,
        item: found.item.label,
      },
      reason,
      quote,
    });
  }
  return [...evidence, ...checks];
}

const MAX_OPTIONS = 12;

/**
 * Fields the Librarian proposes to add to a type (spec 6.2, point 5): a known kind, a label no
 * field of the type has, never one the user refused, and only if the capture gives the
 * information. Always to validate.
 */
function checkNewFields(
  written: LibrarianAnswer['new_fields'],
  input: {
    types: ContextType[];
    refs: PromptRefs;
    rawText: string;
    refused: Array<{ type_id: string; label: string }>;
    newId: () => string;
  },
): ProposalInput[] {
  const proposals: ProposalInput[] = [];
  const kinds: ReadonlySet<string> = new Set(NEW_FIELD_KINDS);
  for (const field of written) {
    if (proposals.length >= MAX_NEW_FIELDS) break;
    const typeId = input.refs.types.get(field.type.trim());
    const type = input.types.find((candidate) => candidate.id === typeId);
    const label = shortText(field.label, 40);
    const quote = checkedQuote(field.quote, input.rawText);
    if (!type || label === '' || !kinds.has(field.kind) || quote === null) continue;
    const wanted = normalizeWords(label);
    const taken =
      type.fields.some((def) => normalizeWords(def.label) === wanted) ||
      input.refused.some(
        (refused) => refused.type_id === type.id && normalizeWords(refused.label) === wanted,
      ) ||
      proposals.some(
        (proposal) =>
          proposal.op === 'add_field' &&
          proposal.payload.type_id === type.id &&
          normalizeWords(proposal.payload.field.label) === wanted,
      );
    if (taken) continue;

    const options = [
      ...new Set(field.options.map((option) => shortText(option, 40)).filter(Boolean)),
    ].slice(0, MAX_OPTIONS);
    const withOptions = field.kind === 'select' || field.kind === 'status';
    if (withOptions && options.length < 2) continue;
    const unit = field.kind === 'number' ? shortText(field.unit, 20) : '';
    const optionKeys: string[] = [];
    const parsed = fieldDefSchema.safeParse({
      key: keyFromLabel(
        label,
        type.fields.map((def) => def.key),
      ),
      label,
      kind: field.kind,
      ...(withOptions
        ? {
            options: options.map((option) => {
              const value = keyFromLabel(option, optionKeys, 'choix');
              optionKeys.push(value);
              return { value, label: option };
            }),
          }
        : {}),
      ...(unit ? { unit } : {}),
    });
    if (!parsed.success) continue;
    proposals.push({
      id: input.newId(),
      op: 'add_field',
      target_entry_id: null,
      payload: { type_id: type.id, field: parsed.data },
      preview: {
        title: type.name,
        type_name: type.name,
        fields: [parsed.data],
        before: {},
        note: null,
      },
      reason: shortText(field.reason, 300),
      quote,
    });
  }
  return proposals;
}
