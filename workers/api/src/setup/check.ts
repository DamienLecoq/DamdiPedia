import {
  automationFields,
  type AutomationField,
  type AutomationValue,
  type ProposedAutomation,
  BLOCK_KINDS,
  BLOCK_LIMITS,
  COLUMN_KINDS,
  columnId,
  type Block,
  type Column as BlockColumn,
  GRID_SOUNDS,
  NOTATION_FORMATS,
  CHORD_INSTRUMENTS,
  type GridRow,
  BUILT_IN_KEYS,
  COUNT_MEASURE,
  DASHBOARD_LIMITS,
  DURATION_MEASURE,
  EXERCISE_KINDS,
  FILTER_OPS,
  filterOpsOf,
  isCoverKind,
  isDateKind,
  isGroupKind,
  isTypeIconName,
  keyFromLabel,
  kindHasOptions,
  MAX_VIEW_FILTERS,
  normalizeWords,
  PICTURE_COVER,
  SETUP_LIMITS,
  setupProposalSchema,
  TYPE_EDITOR_FIELD_KINDS,
  SETUP_VIEW_LAYOUTS,
  SESSIONS_SOURCE,
  WEB_FILLABLE_KINDS,
  WIDGET_KINDS,
  WIDGET_PERIODS,
  type BuiltInKey,
  type FieldDef,
  type FieldKind,
  type FieldOption,
  type ProposedAction,
  type ProposedFormat,
  type ProposedSkill,
  type ProposedType,
  type ProposedView,
  type ProposedWidget,
  type ReusedType,
  type SetupProposal,
  type SetupProposalAnswer,
  type SetupQuestion,
  type SetupQuestionsAnswer,
  type SetupQuestionsResponse,
  type ViewFilter,
  type ViewSort,
} from '@damdipedia/shared';
import type { ContextType } from '../librarian/store';

/**
 * Checks what the AI answers when a space is created (spec 6.2). What does not hold is dropped: a
 * kind or an icon the app does not know, a choice without choices, a field every entry already
 * has (its title, its content), a link to an entry of a type that does not exist, a view setting
 * on a field its type does not have, a repeat, a link between skills that would make a loop. Keys
 * are made as the type editor makes them, and a type the user already has is used again instead
 * of being created twice.
 */

const MAX_LENGTH = {
  question: 200,
  example: 60,
  name: 60,
  label: 60,
  option: 60,
  unit: 20,
  reason: 300,
  skill: 80,
  item: 120,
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

/** The kinds of the type editor: those the AI fills, and links to an entry of a given type. */
function setupKind(kind: string): FieldKind | undefined {
  const wanted = kind.trim();
  return TYPE_EDITOR_FIELD_KINDS.find((candidate) => candidate === wanted);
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

type WrittenType = SetupProposalAnswer['types'][number];
type WrittenField = WrittenType['fields'][number];
type WrittenView = SetupProposalAnswer['views'][number];

/**
 * A number from 0 to 20, its unit "/20" or none: a mark out of 20, which the app has as a kind of
 * its own (shown in stars). Gemini sometimes writes it as a plain number.
 */
function isMarkOutOf20(item: WrittenField): boolean {
  if (item.kind.trim() !== 'number' || finite(item.max) !== 20) return false;
  const min = finite(item.min);
  const unit = shortText(item.unit, MAX_LENGTH.unit).toLowerCase();
  return (min === undefined || min === 0) && (unit === '' || /^(\/|sur )\s*20$/.test(unit));
}

/**
 * `target`: the type an entry_ref field links to, read from what the AI wrote; else undefined.
 * `existing`: the fields the type has already, whose labels and keys are taken.
 */
export function checkFields(
  written: readonly WrittenField[],
  target: (text: string | null) => string | undefined,
  existing: readonly FieldDef[] = [],
): FieldDef[] {
  const defs: FieldDef[] = [];
  const labels = new Set<string>(existing.map((def) => normalizeWords(def.label)));
  for (const item of written) {
    const label = shortText(item.label, MAX_LENGTH.label);
    const labelKey = normalizeWords(label);
    const kind = isMarkOutOf20(item) ? 'rating20' : setupKind(item.kind);
    if (!kind || labelKey === '' || labels.has(labelKey) || BUILT_IN_LABELS.has(labelKey)) {
      continue;
    }
    const def: FieldDef = {
      key: keyFromLabel(
        label,
        [...existing, ...defs].map((field) => field.key),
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
    } else if (kind === 'entry_ref') {
      // A link to a type that is neither proposed nor the user's would link to nothing.
      const typeId = target(item.target);
      if (!typeId) continue;
      def.ref_type_id = typeId;
    }
    if (item.web && WEB_FILLABLE_KINDS.includes(kind)) def.web_fillable = true;
    labels.add(labelKey);
    defs.push(def);
    if (defs.length >= SETUP_LIMITS.fields) break;
  }
  return defs;
}

// Blocks of the template -------------------------------------------------------------------------

type WrittenBlock = WrittenType['blocks'][number];

/** A short label, or null when empty. */
function optionalLabel(text: string | null): string | null {
  return shortText(text, BLOCK_LIMITS.label) || null;
}

/**
 * The blocks of a type's template (spec 10.4). A kind the app does not know, a table without
 * columns and a repeat of a title are dropped. Sections start from the parts the AI named, empty;
 * a table and steps start empty.
 */
export function checkBlocks(written: readonly WrittenBlock[]): Block[] {
  const blocks: Block[] = [];
  const titles = new Set<string>();
  for (const item of written) {
    const kind = BLOCK_KINDS.find((candidate) => candidate === item.kind.trim());
    const title = shortText(item.title, BLOCK_LIMITS.title);
    const key = normalizeWords(title);
    if (!kind || (key !== '' && titles.has(key))) continue;
    let block: Block;
    if (kind === 'table') {
      const columns: BlockColumn[] = [];
      const labels = new Set<string>();
      for (const column of item.columns) {
        const label = shortText(column.label, BLOCK_LIMITS.label);
        const labelKey = normalizeWords(label);
        if (labelKey === '' || labels.has(labelKey)) continue;
        labels.add(labelKey);
        const columnKind =
          COLUMN_KINDS.find((candidate) => candidate === column.kind.trim()) ?? 'text';
        columns.push({
          id: columnId(
            label,
            columns.map((one) => one.id),
          ),
          label,
          kind: columnKind,
          unit: columnKind === 'number' ? shortText(column.unit, BLOCK_LIMITS.unit) || null : null,
        });
        if (columns.length >= BLOCK_LIMITS.columns) break;
      }
      if (columns.length === 0) continue;
      block = { kind, config: { title, columns }, data: { rows: [] } };
    } else if (kind === 'sections') {
      block = {
        kind,
        config: {
          title,
          line_label: optionalLabel(item.line_label),
          text_label: optionalLabel(item.text_label),
          repeats: item.repeats,
        },
        data: {
          sections: uniqueTexts(item.parts, BLOCK_LIMITS.name, BLOCK_LIMITS.sections).map(
            (name) => ({ name, line: '', text: '', repeat: 1 }),
          ),
        },
      };
    } else if (kind === 'notation') {
      const format = NOTATION_FORMATS.find((candidate) => candidate === item.format?.trim());
      if (!format) continue;
      const instrument =
        CHORD_INSTRUMENTS.find((candidate) => candidate === item.instrument?.trim()) ?? 'guitar';
      block = { kind, config: { title, format, instrument }, data: { text: '' } };
    } else if (kind === 'steps') {
      block = { kind, config: { title, durations: item.durations }, data: { steps: [] } };
    } else {
      const rows: GridRow[] = [];
      const labels = new Set<string>();
      for (const line of item.lines) {
        const label = shortText(line.label, BLOCK_LIMITS.label);
        const labelKey = normalizeWords(label);
        if (labelKey === '' || labels.has(labelKey)) continue;
        labels.add(labelKey);
        const sound = GRID_SOUNDS.find((candidate) => candidate === line.sound?.trim()) ?? null;
        rows.push({
          id: columnId(
            label,
            rows.map((row) => row.id),
          ),
          label,
          sound,
        });
        if (rows.length >= BLOCK_LIMITS.gridRows) break;
      }
      if (rows.length === 0) continue;
      const days = item.days;
      const whole = (value: number | null, min: number, max: number, fallback: number) =>
        value !== null && Number.isFinite(value)
          ? Math.min(max, Math.max(min, Math.round(value)))
          : fallback;
      block = {
        kind,
        config: {
          title,
          rows: days ? rows.map((row) => ({ ...row, sound: null })) : rows,
          cells: whole(item.cells, 1, BLOCK_LIMITS.cells, days ? 7 : 16),
          group: days ? 7 : whole(item.group, 1, BLOCK_LIMITS.group, 4),
          count: days ? 'days' : 'beats',
        },
        data: {
          tempo: whole(item.tempo, BLOCK_LIMITS.tempoMin, BLOCK_LIMITS.tempoMax, 90),
          on: {},
        },
      };
    }
    if (key !== '') titles.add(key);
    blocks.push(block);
    if (blocks.length >= BLOCK_LIMITS.perTemplate) break;
  }
  return blocks;
}

// Views -------------------------------------------------------------------------------------------

/** What every entry has, by the names the AI may give it (spec 3: title and dates). */
const BUILT_IN_NAMES: ReadonlyMap<string, BuiltInKey> = new Map([
  ['titre', '$title'],
  ['title', '$title'],
  ['nom', '$title'],
  ['modifiee', '$updated'],
  ['modifiee le', '$updated'],
  ['derniere modification', '$updated'],
  ['creee', '$created'],
  ['creee le', '$created'],
  ['date de creation', '$created'],
]);

const PICTURE_NAMES: ReadonlySet<string> = new Set([
  'image jointe',
  'image',
  'photo',
  PICTURE_COVER,
]);

const DATE_KEYS: ReadonlySet<string> = new Set(['$updated', '$created']);

interface Column {
  key: string;
  def: FieldDef | null;
}

/** A field of the view's type, or what every entry has, by its name or its key. */
function columnOf(fields: readonly FieldDef[], text: string | null): Column | undefined {
  const wanted = normalizeWords(text ?? '');
  if (wanted === '') return undefined;
  const def = fields.find(
    (candidate) => normalizeWords(candidate.label) === wanted || candidate.key === wanted,
  );
  if (def) return { key: def.key, def };
  const builtIn = BUILT_IN_NAMES.get(wanted) ?? BUILT_IN_KEYS.find((key) => key === wanted);
  return builtIn && builtIn !== '$type' ? { key: builtIn, def: null } : undefined;
}

function optionValues(def: FieldDef | null, text: string): string[] {
  const values = text
    .split(/[,;/]/)
    .map((part) => normalizeWords(part))
    .flatMap((wanted) => {
      const option = def?.options?.find(
        (candidate) =>
          normalizeWords(candidate.label) === wanted || normalizeWords(candidate.value) === wanted,
      );
      return option ? [option.value] : [];
    });
  return [...new Set(values)];
}

function numberOf(text: string): number | undefined {
  const match = /^[-+]?\d+(?:[.,]\d+)?/.exec(text.trim());
  const value = match ? Number(match[0].replace(',', '.')) : Number.NaN;
  return Number.isFinite(value) ? value : undefined;
}

/** A filter as the view engine reads it, or undefined when it does not fit its column. */
function checkFilter(
  fields: readonly FieldDef[],
  written: WrittenView['filters'][number],
): ViewFilter | undefined {
  const column = columnOf(fields, written.field);
  const op = FILTER_OPS.find((candidate) => candidate === written.op.trim());
  if (!column || !op || !filterOpsOf(column.key, column.def).includes(op)) return undefined;
  const value = (written.value ?? '').trim();
  switch (op) {
    case 'contains': {
      const text = shortText(value, MAX_LENGTH.option);
      return text ? { key: column.key, op, value: text } : undefined;
    }
    case 'is':
    case 'has': {
      const values = optionValues(column.def, value);
      return values.length > 0 ? { key: column.key, op, value: values } : undefined;
    }
    case 'gte':
    case 'lte': {
      const isDate = column.def ? column.def.kind === 'date' : DATE_KEYS.has(column.key);
      if (isDate) {
        return /^\d{4}-\d{2}-\d{2}$/.test(value) ? { key: column.key, op, value } : undefined;
      }
      const number = numberOf(value);
      return number === undefined ? undefined : { key: column.key, op, value: number };
    }
    default:
      return { key: column.key, op };
  }
}

/** What the view shows, of a type proposed or used again: its fields name the columns. */
interface ViewType {
  id: string;
  fields: readonly FieldDef[];
}

function checkView(written: WrittenView, type: ViewType): Omit<ProposedView, 'name' | 'reason'> {
  const layout =
    SETUP_VIEW_LAYOUTS.find((candidate) => candidate === written.layout.trim()) ?? 'table';
  const column = (text: string | null) => columnOf(type.fields, text);

  const sortColumn = column(written.sort_field);
  const sort: ViewSort | null = sortColumn
    ? { key: sortColumn.key, dir: written.sort_dir?.trim() === 'desc' ? 'desc' : 'asc' }
    : null;

  const groupColumn = column(written.group_by);
  const groupBy = groupColumn?.def && isGroupKind(groupColumn.def.kind) ? groupColumn.key : null;

  const filters: ViewFilter[] = [];
  for (const item of written.filters) {
    const filter = checkFilter(type.fields, item);
    if (filter && !filters.some((other) => other.key === filter.key && other.op === filter.op)) {
      filters.push(filter);
    }
    if (filters.length >= MAX_VIEW_FILTERS) break;
  }

  // The title always shows; the creation date is hidden, as in a view made by hand.
  const hidden = new Set<string>(['$created']);
  for (const name of written.hidden) {
    const hiddenColumn = column(name);
    if (hiddenColumn && hiddenColumn.key !== '$title') hidden.add(hiddenColumn.key);
  }

  let cover: string | null = null;
  if (layout === 'gallery') {
    const coverColumns = type.fields.filter((def) => isCoverKind(def.kind));
    const wanted = normalizeWords(written.cover ?? '');
    const chosen = coverColumns.find(
      (def) => normalizeWords(def.label) === wanted || def.key === wanted,
    );
    cover = chosen
      ? chosen.key
      : PICTURE_NAMES.has(wanted)
        ? PICTURE_COVER
        : (coverColumns[0]?.key ?? PICTURE_COVER);
  }

  // A timeline or a calendar places its entries on a date field, or on their creation.
  let dated: { date_by: string } | null = null;
  if (layout === 'timeline' || layout === 'calendar') {
    const dateColumn = column(written.date_field ?? null);
    const isDate = dateColumn?.def
      ? isDateKind(dateColumn.def.kind)
      : DATE_KEYS.has(dateColumn?.key ?? '');
    const firstDate = type.fields.find((def) => isDateKind(def.kind));
    dated = { date_by: dateColumn && isDate ? dateColumn.key : (firstDate?.key ?? '$created') };
  }

  return {
    layout,
    type_id: type.id,
    config: {
      sort,
      filters,
      group_by: layout === 'table' || layout === 'gallery' ? groupBy : null,
      hidden: [...hidden],
      cover,
      ...dated,
    },
  };
}

// Formats of training -----------------------------------------------------------------------------

/** The formats of training proposed (spec 6.6): known ones, each once, in their order. */
export function checkFormats(
  written: SetupProposalAnswer['training_formats'] | undefined,
): ProposedFormat[] {
  const kept: ProposedFormat[] = [];
  for (const item of written ?? []) {
    const format = item.format.trim().toLowerCase();
    const known = EXERCISE_KINDS.find((kind) => kind === format);
    if (!known || kept.some((one) => one.format === known)) continue;
    kept.push({ format: known, reason: shortText(item.reason, MAX_LENGTH.reason) });
  }
  return kept;
}

// Actions of the space ----------------------------------------------------------------------------

type WrittenAction = SetupProposalAnswer['actions'][number];

const SPACE_NAMES: ReadonlySet<string> = new Set(['espace', 'space', 'l espace']);
const ALL_ENTRIES_NAMES: ReadonlySet<string> = new Set(['fiches', 'toutes', 'toutes les fiches']);

/**
 * The actions proposed for the new space (step 7, lot 3): a name and an instruction, on the space
 * (over 7, 30 or 365 days, or all of it), on the entries of one of its types, or on all of them;
 * an answer or a new entry. One named like another is left out, and so is one on a type that is
 * not part of the space.
 */
export function checkActions(
  written: readonly WrittenAction[] | undefined,
  types: ReadonlyMap<string, ViewType>,
  typeNamed: (text: string | null) => string | undefined,
): ProposedAction[] {
  const kept: ProposedAction[] = [];
  for (const item of written ?? []) {
    if (kept.length >= SETUP_LIMITS.actions) break;
    const name = shortText(item.name, 60);
    const instruction = shortText(item.instruction, 500);
    if (name === '' || instruction === '') continue;
    if (kept.some((other) => normalizeWords(other.name) === normalizeWords(name))) continue;
    const on = normalizeWords(item.on);
    let target: ProposedAction['target'] = 'entry';
    let typeId: string | null = null;
    if (SPACE_NAMES.has(on)) target = 'space';
    else if (!ALL_ENTRIES_NAMES.has(on)) {
      const id = typeNamed(item.on);
      if (!id || !types.has(id)) continue;
      typeId = id;
    }
    const days = item.period_days;
    kept.push({
      name,
      instruction,
      target,
      type_id: typeId,
      period_days: target === 'space' && (days === 7 || days === 30 || days === 365) ? days : null,
      knowledge: item.knowledge.trim() === 'base_general' ? 'base_general' : 'base',
      output: item.output.trim() === 'new_entry' ? 'new_entry' : 'answer',
      reason: shortText(item.reason, MAX_LENGTH.reason),
    });
  }
  return kept;
}

// Automations ------------------------------------------------------------------------------------

type WrittenAutomation = SetupProposalAnswer['automations'][number];

const EMPTY_NAMES: ReadonlySet<string> = new Set(['vide', 'aucun', 'aucune', 'rien', 'empty']);
const YES_NAMES: ReadonlySet<string> = new Set(['oui', 'coche', 'cochee', 'vrai', 'true']);
const NO_NAMES: ReadonlySet<string> = new Set([
  'non',
  'pas coche',
  'pas cochee',
  'decoche',
  'faux',
  'false',
]);

/** A field a rule names, by its key or its label. */
function ruleField(
  fields: readonly AutomationField[],
  text: string | null,
): AutomationField | undefined {
  const wanted = normalizeWords(text ?? '');
  if (wanted === '') return undefined;
  return fields.find(
    (field) => normalizeWords(field.key) === wanted || normalizeWords(field.label) === wanted,
  );
}

/**
 * A value a rule names: an option by its value or its label, yes or no for a checkbox, « vide »
 * for an empty field (null). Undefined when the field cannot hold it.
 */
function ruleValue(
  field: AutomationField,
  text: string | null,
): AutomationValue | null | undefined {
  const wanted = normalizeWords(text ?? '');
  if (wanted === '') return undefined;
  if (EMPTY_NAMES.has(wanted)) return field.can_be_empty ? null : undefined;
  const choice = field.choices.find(
    (one) => normalizeWords(String(one.value)) === wanted || normalizeWords(one.label) === wanted,
  );
  if (choice) return choice.value;
  if (field.choices.some((one) => typeof one.value === 'boolean')) {
    if (YES_NAMES.has(wanted)) return true;
    if (NO_NAMES.has(wanted)) return false;
  }
  return undefined;
}

/**
 * The automations of the new space: each on a type of the space, changing one of its fields that
 * holds a choice to a value it can hold, when worked on or when another such field takes a value.
 * One that names a field or a value the type does not have is left out, and so is one that does
 * what another does.
 */
export function checkAutomations(
  written: readonly WrittenAutomation[] | undefined,
  types: ReadonlyMap<string, ViewType>,
  typeNamed: (text: string | null) => string | undefined,
): ProposedAutomation[] {
  const kept: ProposedAutomation[] = [];
  for (const item of written ?? []) {
    if (kept.length >= SETUP_LIMITS.automations) break;
    const typeId = typeNamed(item.on);
    const type = typeId ? types.get(typeId) : undefined;
    if (!typeId || !type) continue;
    const fields = automationFields({ system_kind: null, fields: [...type.fields] });
    const changed = ruleField(fields, item.field);
    const value = changed ? ruleValue(changed, item.value) : undefined;
    if (!changed || value === undefined || value === null) continue;
    let whenField: string | null = null;
    let whenValue: AutomationValue | null = null;
    if ((item.when_field ?? '').trim() !== '') {
      const watched = ruleField(fields, item.when_field);
      const taken = watched ? ruleValue(watched, item.when_value) : undefined;
      if (!watched || watched.key === changed.key || taken === undefined || taken === null)
        continue;
      whenField = watched.key;
      whenValue = taken;
    }
    const from: (AutomationValue | null)[] = [];
    for (const text of item.only_from) {
      const one = ruleValue(changed, text);
      if (one !== undefined && one !== value && !from.includes(one)) from.push(one);
    }
    const rule: ProposedAutomation = {
      type_id: typeId,
      trigger: whenField === null ? 'worked_on' : 'field_set',
      when_field: whenField,
      when_value: whenValue,
      field: changed.key,
      value,
      only_from: from.length > 0 ? from : null,
      reason: shortText(item.reason, MAX_LENGTH.reason),
    };
    if (
      kept.some(
        (other) =>
          other.type_id === rule.type_id &&
          other.trigger === rule.trigger &&
          other.when_field === rule.when_field &&
          other.when_value === rule.when_value &&
          other.field === rule.field,
      )
    ) {
      continue;
    }
    kept.push(rule);
  }
  return kept;
}

// Widgets of the dashboard ------------------------------------------------------------------------

type WrittenWidget = SetupProposalAnswer['widgets'][number];

const SESSION_NAMES: ReadonlySet<string> = new Set([
  'seance',
  'seances',
  'session',
  'sessions',
  'journal',
]);
const DURATION_NAMES: ReadonlySet<string> = new Set(['duree', 'temps', 'duration', 'heures']);

/**
 * The widgets of the new space's dashboard: known kinds, on the sessions or on a type of the space,
 * a number field of it summed or entries counted. One showing what another shows already is left
 * out, and so is one on a type that is not part of the space.
 */
export function checkWidgets(
  written: readonly WrittenWidget[] | undefined,
  types: ReadonlyMap<string, ViewType>,
  typeNamed: (text: string | null) => string | undefined,
  newId: () => string,
): ProposedWidget[] {
  const kept: ProposedWidget[] = [];
  for (const item of written ?? []) {
    if (kept.length >= SETUP_LIMITS.widgets) break;
    const kind = WIDGET_KINDS.find((candidate) => candidate === item.kind.trim().toLowerCase());
    if (!kind) continue;
    const sourceName = normalizeWords(item.source ?? '');
    let source: string = SESSIONS_SOURCE;
    let type: ViewType | undefined;
    if (
      kind !== 'skills' &&
      kind !== 'goals' &&
      sourceName !== '' &&
      !SESSION_NAMES.has(sourceName)
    ) {
      const typeId = typeNamed(item.source);
      type = typeId ? types.get(typeId) : undefined;
      if (!type) continue;
      source = type.id;
    }
    const measureName = normalizeWords(item.measure ?? '');
    let measure = COUNT_MEASURE;
    if (kind === 'number' || kind === 'monthly') {
      if (!type && DURATION_NAMES.has(measureName)) measure = DURATION_MEASURE;
      const summed = type?.fields.find(
        (def) =>
          (def.kind === 'number' || def.kind === 'duration') &&
          (normalizeWords(def.label) === measureName || def.key === measureName),
      );
      if (summed) measure = summed.key;
    }
    const period =
      WIDGET_PERIODS.find((candidate) => candidate === item.period?.trim().toLowerCase()) ??
      (type ? 'all' : 'month');
    const dateField = type?.fields.find((def) => isDateKind(def.kind));
    const widget: ProposedWidget = {
      id: newId(),
      kind,
      title: shortText(item.title, DASHBOARD_LIMITS.title),
      space_id: null,
      source,
      measure,
      period,
      months: 6,
      date_by: dateField?.key ?? '$created',
      count: 5,
      reason: shortText(item.reason, MAX_LENGTH.reason),
    };
    const same = (other: ProposedWidget) =>
      other.kind === widget.kind &&
      (kind === 'skills' ||
        kind === 'goals' ||
        (other.source === widget.source &&
          other.measure === widget.measure &&
          (kind !== 'number' || other.period === widget.period)));
    if (kept.some(same)) continue;
    kept.push(widget);
  }
  return kept;
}

// Skills ------------------------------------------------------------------------------------------

type WrittenSkill = SetupProposalAnswer['skills'][number];

/** Whether `to` can be reached from `from` by the links given. */
function reaches(links: ReadonlyMap<string, readonly string[]>, from: string, to: string): boolean {
  const seen = new Set<string>();
  const next = [from];
  while (next.length > 0) {
    const id = next.pop();
    if (id === undefined || seen.has(id)) continue;
    if (id === to) return true;
    seen.add(id);
    next.push(...(links.get(id) ?? []));
  }
  return false;
}

/**
 * The skills of the new space (spec 6.4, annex A2): each title once, its things to know each once.
 * `part_of` and `after` name other skills proposed, by their titles; a link to an unknown skill,
 * to itself, or that would make a loop is dropped, as the app refuses it by hand.
 */
export function checkSkills(
  written: readonly WrittenSkill[],
  newId: () => string,
): ProposedSkill[] {
  const kept: Array<{ skill: ProposedSkill; item: WrittenSkill }> = [];
  for (const item of written) {
    if (kept.length >= SETUP_LIMITS.skills) break;
    const title = shortText(item.title, MAX_LENGTH.skill);
    const key = normalizeWords(title);
    if (key === '' || kept.some(({ skill }) => normalizeWords(skill.title) === key)) continue;
    kept.push({
      skill: {
        id: newId(),
        title,
        items: uniqueTexts(item.items, MAX_LENGTH.item, SETUP_LIMITS.items),
        part_of: null,
        after: [],
        reason: shortText(item.reason, MAX_LENGTH.reason),
      },
      item,
    });
  }

  const idOf = (text: string | null): string | undefined => {
    const wanted = normalizeWords(text ?? '');
    if (wanted === '') return undefined;
    return kept.find(({ skill }) => normalizeWords(skill.title) === wanted)?.skill.id;
  };

  // "A is part of B" and "A comes before B", each without a loop of its kind.
  const parents = new Map<string, string[]>();
  const following = new Map<string, string[]>();
  for (const { skill, item } of kept) {
    const parent = idOf(item.part_of);
    if (parent && parent !== skill.id && !reaches(parents, parent, skill.id)) {
      skill.part_of = parent;
      parents.set(skill.id, [parent]);
    }
  }
  for (const { skill, item } of kept) {
    for (const title of item.after) {
      const before = idOf(title);
      if (!before || before === skill.id || skill.after.includes(before)) continue;
      if (reaches(following, skill.id, before)) continue;
      skill.after.push(before);
      following.set(before, [...(following.get(before) ?? []), skill.id]);
    }
  }
  return kept.map(({ skill }) => skill);
}

// The proposal ------------------------------------------------------------------------------------

export interface CheckProposalInput {
  answer: SetupProposalAnswer;
  /** The user's own types, as the AI read them. */
  types: ContextType[];
  /** The references the AI read them by ("t1"), and their ids. */
  refs: ReadonlyMap<string, string>;
  /** Ids of the new types, for this proposal only. */
  newId?: () => string;
  /** The name of the new space: it tells apart a new type named like one of the user's. */
  spaceName?: string;
}

export function checkProposal({
  answer,
  types,
  refs,
  newId = () => crypto.randomUUID(),
  spaceName = '',
}: CheckProposalInput): SetupProposal {
  const typeByName = new Map(types.map((type) => [normalizeWords(type.name), type]));
  const typesById = new Map(types.map((type) => [type.id, type]));

  const reuse: ReusedType[] = [];
  const addReuse = (typeId: string, reason: string) => {
    if (!typesById.has(typeId) || reuse.some((item) => item.type_id === typeId)) return;
    if (reuse.length >= SETUP_LIMITS.types) return;
    reuse.push({ type_id: typeId, reason: shortText(reason, MAX_LENGTH.reason) });
  };
  for (const item of answer.reuse) {
    const typeId = refs.get(item.type.trim());
    if (typeId) addReuse(typeId, item.reason);
  }

  // The new types first, by name: a field may link to one proposed after it.
  const kept: Array<{ id: string; name: string; item: WrittenType }> = [];
  for (const item of answer.types) {
    let name = shortText(item.name, MAX_LENGTH.name);
    let key = normalizeWords(name);
    if (key === '') continue;
    const existing = typeByName.get(key);
    if (existing) {
      // A type the user already has is used again, never created twice; unless the AI set a
      // template of its own for this domain: then it is a new type, named after the space.
      const other = shortText(`${name} (${spaceName.trim()})`, MAX_LENGTH.name);
      if (
        item.blocks.length === 0 ||
        spaceName.trim() === '' ||
        typeByName.has(normalizeWords(other))
      ) {
        addReuse(existing.id, item.reason);
        continue;
      }
      name = other;
      key = normalizeWords(name);
    }
    if (kept.some((type) => normalizeWords(type.name) === key)) continue;
    if (kept.length >= SETUP_LIMITS.types) continue;
    kept.push({ id: newId(), name, item });
  }

  /** A type named by the AI: one proposed here, or one of the user's, by reference or name. */
  const typeNamed = (text: string | null): string | undefined => {
    const wanted = (text ?? '').trim();
    if (wanted === '') return undefined;
    const byRef = refs.get(wanted);
    if (byRef && typesById.has(byRef)) return byRef;
    const key = normalizeWords(wanted);
    return kept.find((type) => normalizeWords(type.name) === key)?.id ?? typeByName.get(key)?.id;
  };

  const created: ProposedType[] = kept.map(({ id, name, item }) => {
    const icon = item.icon.trim();
    return {
      id,
      name,
      icon: isTypeIconName(icon) ? icon : null,
      fields: checkFields(item.fields, typeNamed),
      blocks: checkBlocks(item.blocks),
      reason: shortText(item.reason, MAX_LENGTH.reason),
    };
  });

  // Views show a type of the new space: one created, or one used again.
  const viewTypes = new Map<string, ViewType>([
    ...created.map((type): [string, ViewType] => [type.id, type]),
    ...reuse.flatMap((item): Array<[string, ViewType]> => {
      const type = typesById.get(item.type_id);
      return type ? [[type.id, type]] : [];
    }),
  ]);
  const views: ProposedView[] = [];
  for (const item of answer.views) {
    if (views.length >= SETUP_LIMITS.views) break;
    const name = shortText(item.name, MAX_LENGTH.name);
    const typeId = typeNamed(item.type);
    const type = typeId ? viewTypes.get(typeId) : undefined;
    if (name === '' || !type) continue;
    if (views.some((view) => normalizeWords(view.name) === normalizeWords(name))) continue;
    views.push({
      name,
      ...checkView(item, type),
      reason: shortText(item.reason, MAX_LENGTH.reason),
    });
  }

  const skills = checkSkills(answer.skills, newId);
  const trainingFormats = checkFormats(answer.training_formats);
  const widgets = checkWidgets(answer.widgets, viewTypes, typeNamed, newId);
  const actions = checkActions(answer.actions, viewTypes, typeNamed);
  const automations = checkAutomations(answer.automations, viewTypes, typeNamed);

  // The same rules as any type and view the app saves: valid definitions, keys used once.
  return setupProposalSchema.parse({
    types: created,
    reuse,
    views,
    skills,
    training_formats: trainingFormats,
    widgets,
    actions,
    automations,
  });
}
