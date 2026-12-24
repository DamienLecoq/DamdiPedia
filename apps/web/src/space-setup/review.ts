import {
  automationDraftSchema,
  checkAutomation,
  type ProposedAutomation,
  type Block,
  templateDoc,
  type ExerciseKind,
  isBuiltInKey,
  keyFromLabel,
  PICTURE_COVER,
  type FieldDef,
  type ProposedAction,
  type SetupProposal,
  type ViewConfig,
  type ViewFilter,
  type ViewLayout,
  type Widget,
  COUNT_MEASURE,
} from '@damdipedia/shared';
import { widgetTitle } from '@/dashboards/widgets';
import { describeRule } from '@/automations/describe';
import type {
  NewSpaceAction,
  NewSpaceAutomation,
  NewSpaceSkill,
  NewSpaceWithTypes,
  TypeInput,
} from '@/data/repo';
import { actionsText } from '@/texts/actions';
import { common } from '@/texts/common';
import { spaceSetupText } from '@/texts/spaces';
import { fieldKindLabels } from '@/texts/types';
import { viewsText } from '@/texts/views';
import { draftProblems, type DraftProblems } from '@/type-editor/draft';

/**
 * The AI's proposal for a new space, as the person reviews it (spec 6.2): every type, every field,
 * every existing type, every view, every skill and every thing to know is kept by default, and can
 * be renamed or left out.
 */
export interface SetupReview {
  types: TypeLine[];
  reuse: ReuseLine[];
  views: ViewLine[];
  skills: SkillLine[];
  /** The training formats proposed (spec 6.6), in the AI's order. */
  formats: FormatLine[];
  /** The widgets of the space's dashboard, in the AI's order. */
  widgets: WidgetLine[];
  /** The actions proposed for the space (step 7, lot 3). */
  actions: ActionLine[];
  /** The automations proposed for the space (step 7, lot 4). */
  automations: AutomationLine[];
}

export interface AutomationLine {
  key: string;
  kept: boolean;
  /** On a new type (its id in the proposal) or an existing one, its fields by the AI's keys. */
  rule: Omit<ProposedAutomation, 'reason'>;
  reason: string;
}

export interface ActionLine {
  key: string;
  kept: boolean;
  /** On the space, or on the entries of a new type (its id in the proposal), an existing one or all. */
  action: Omit<ProposedAction, 'reason'>;
  reason: string;
}

export interface WidgetLine {
  key: string;
  kept: boolean;
  /** On the sessions, or on a new type (its id in the proposal) or an existing one. */
  widget: Widget;
  reason: string;
}

export interface FormatLine {
  key: string;
  kept: boolean;
  format: ExerciseKind;
  reason: string;
}

/** A skill of the new space (spec 6.4, annex A2), with its things to know. */
export interface SkillLine {
  key: string;
  /** Its id in the proposal: `partOf` and `after` name the others by it. */
  id: string;
  kept: boolean;
  title: string;
  reason: string;
  items: ItemLine[];
  partOf: string | null;
  after: string[];
}

export interface ItemLine {
  key: string;
  kept: boolean;
  label: string;
}

export interface TypeLine {
  key: string;
  /** The type's id in the proposal: links to an entry of this type and views name it by it. */
  id: string;
  kept: boolean;
  name: string;
  icon: string | null;
  reason: string;
  fields: FieldLine[];
  /** The blocks of its template (spec 10.4), each kept or left out. */
  blocks: BlockLine[];
}

export interface BlockLine {
  kept: boolean;
  block: Block;
}

/** The field's key is the AI's: unique in its type, it names the line until the creation. */
export interface FieldLine {
  kept: boolean;
  def: FieldDef;
}

export interface ReuseLine {
  key: string;
  kept: boolean;
  typeId: string;
  name: string;
  reason: string;
  /** The type's fields, as the views of the proposal name them. */
  fields: FieldDef[];
}

export interface ViewLine {
  key: string;
  kept: boolean;
  name: string;
  layout: ViewLayout;
  /** A new type's id in the proposal, or an existing type's. */
  typeId: string;
  config: ViewConfig;
  reason: string;
}

/** The account's types, as the review names them. */
export type AccountType = { id: string; name: string; fields: FieldDef[] };

/**
 * `types`: the account's types, to name the old ones proposed and the types fields link to. One
 * gone meanwhile is left out, with the views of it.
 */
export function reviewOf(proposal: SetupProposal, types: readonly AccountType[]): SetupReview {
  const accountTypes = new Map(types.map((type) => [type.id, type]));
  const reuse = proposal.reuse.flatMap((reused): ReuseLine[] => {
    const type = accountTypes.get(reused.type_id);
    if (type === undefined) return [];
    return [
      {
        key: `reuse-${reused.type_id}`,
        kept: true,
        typeId: reused.type_id,
        name: type.name,
        reason: reused.reason,
        fields: type.fields,
      },
    ];
  });
  const shown = new Set([
    ...proposal.types.map((type) => type.id),
    ...reuse.map((line) => line.typeId),
  ]);
  return {
    types: proposal.types.map((type, index) => ({
      key: `type-${index}`,
      id: type.id,
      kept: true,
      name: type.name,
      icon: type.icon,
      reason: type.reason,
      fields: type.fields.map((def) => ({ kept: true, def })),
      blocks: type.blocks.map((block) => ({ kept: true, block })),
    })),
    reuse,
    views: proposal.views.flatMap((view, index): ViewLine[] =>
      shown.has(view.type_id)
        ? [
            {
              key: `view-${index}`,
              kept: true,
              name: view.name,
              layout: view.layout,
              typeId: view.type_id,
              config: view.config,
              reason: view.reason,
            },
          ]
        : [],
    ),
    skills: proposal.skills.map((skill, index) => ({
      key: `skill-${index}`,
      id: skill.id,
      kept: true,
      title: skill.title,
      reason: skill.reason,
      items: skill.items.map((label, itemIndex) => ({
        key: `skill-${index}-${itemIndex}`,
        kept: true,
        label,
      })),
      partOf: skill.part_of,
      after: skill.after,
    })),
    formats: (proposal.training_formats ?? []).map((proposed) => ({
      key: `format-${proposed.format}`,
      kept: true,
      format: proposed.format,
      reason: proposed.reason,
    })),
    widgets: (proposal.widgets ?? []).flatMap(({ reason, ...widget }, index): WidgetLine[] =>
      widget.kind === 'skills' ||
      widget.kind === 'goals' ||
      widget.source === '$sessions' ||
      shown.has(widget.source)
        ? [{ key: `widget-${index}`, kept: true, widget, reason }]
        : [],
    ),
    actions: (proposal.actions ?? []).flatMap(({ reason, ...action }, index): ActionLine[] =>
      action.type_id === null || shown.has(action.type_id)
        ? [{ key: `action-${index}`, kept: true, action, reason }]
        : [],
    ),
    automations: (proposal.automations ?? []).flatMap(
      ({ reason, ...rule }, index): AutomationLine[] =>
        shown.has(rule.type_id) ? [{ key: `automation-${index}`, kept: true, rule, reason }] : [],
    ),
  };
}

/** The type of an automation's entries: a new type or an existing one. */
function automationType(
  review: SetupReview,
  line: AutomationLine,
): TypeLine | ReuseLine | undefined {
  const id = line.rule.type_id;
  return (
    review.types.find((type) => type.id === id) ?? review.reuse.find((type) => type.typeId === id)
  );
}

/** An automation is created when it is kept and its type is part of the space. */
export function automationAvailable(review: SetupReview, line: AutomationLine): boolean {
  return automationType(review, line)?.kept ?? false;
}

/** « Règle : Morceau · quand j’y travaille, « Statut » passe à « En cours » ». */
export function automationLabel(review: SetupReview, line: AutomationLine): string {
  const type = automationType(review, line);
  const fields = !type
    ? []
    : 'typeId' in type
      ? type.fields
      : type.fields.map((field) => field.def);
  const { title, effect } = describeRule(
    line.rule,
    type?.name.trim() || spaceSetupText.unnamedType,
    { system_kind: null, fields },
  );
  return spaceSetupText.proposeAutomation(title, effect);
}

/** The type an action's entries are of, when it names one: a new type or an existing one. */
function actionType(review: SetupReview, line: ActionLine): TypeLine | ReuseLine | undefined {
  const id = line.action.type_id;
  return id === null
    ? undefined
    : (review.types.find((type) => type.id === id) ??
        review.reuse.find((type) => type.typeId === id));
}

/** An action is created when it is kept and the type it names, if any, is part of the space. */
export function actionAvailable(review: SetupReview, line: ActionLine): boolean {
  return line.action.type_id === null || (actionType(review, line)?.kept ?? false);
}

/** « Action « Fiche mémo », sur les fiches « Leçon » ». */
export function actionLabel(review: SetupReview, line: ActionLine): string {
  const { action } = line;
  const scope =
    action.target === 'space'
      ? spaceSetupText.actionOnSpace(actionsText.periods[action.period_days ?? 'all'])
      : action.type_id === null
        ? spaceSetupText.actionOnEntries
        : spaceSetupText.actionOnType(
            actionType(review, line)?.name.trim() || spaceSetupText.unnamedType,
          );
  return spaceSetupText.proposeAction(action.name, scope);
}

/** The type a widget counts or lists, when it is one: a new type or an existing one proposed. */
function widgetType(review: SetupReview, widget: Widget): TypeLine | ReuseLine | undefined {
  return (
    review.types.find((line) => line.id === widget.source) ??
    review.reuse.find((line) => line.typeId === widget.source)
  );
}

/** A widget is created when it is kept and the type it shows, if any, is part of the space. */
export function widgetAvailable(review: SetupReview, line: WidgetLine): boolean {
  if (
    line.widget.source === '$sessions' ||
    line.widget.kind === 'skills' ||
    line.widget.kind === 'goals'
  ) {
    return true;
  }
  return widgetType(review, line.widget)?.kept ?? false;
}

/** « Temps de séance », « Fiches « Jeu » »: as its dashboard will name it. */
export function widgetLabel(review: SetupReview, line: WidgetLine): string {
  return widgetTitle(line.widget, {
    type: () => {
      const type = widgetType(review, line.widget);
      if (!type) return undefined;
      return 'typeId' in type
        ? { name: type.name, fields: type.fields }
        : { name: type.name.trim() || spaceSetupText.unnamedType, fields: keptFields(type) };
    },
    view: () => undefined,
  });
}

/** The type a new type's field links to, or a view shows: its name, and whether it will exist. */
export interface TypeTarget {
  name: string;
  kept: boolean;
}

/**
 * The types a field or a view may name: the new types (kept or not), the existing types proposed
 * (kept or not), and every other type of the account, which stays whatever is chosen.
 */
export function typeTargets(
  review: SetupReview,
  types: readonly { id: string; name: string }[],
): Map<string, TypeTarget> {
  const targets = new Map<string, TypeTarget>(
    types.map((type) => [type.id, { name: type.name, kept: true }]),
  );
  for (const line of review.types) {
    targets.set(line.id, { name: line.name.trim() || spaceSetupText.unnamedType, kept: line.kept });
  }
  return targets;
}

/** A view is created when it is kept and its type is part of the space. */
export function viewAvailable(review: SetupReview, line: ViewLine): boolean {
  const type =
    review.types.find((candidate) => candidate.id === line.typeId) ??
    review.reuse.find((candidate) => candidate.typeId === line.typeId);
  return type?.kept ?? false;
}

export function lineCount(review: SetupReview): number {
  return (
    review.types.length +
    review.reuse.length +
    review.views.length +
    review.skills.length +
    review.formats.length +
    review.widgets.length +
    review.actions.length +
    review.automations.length
  );
}

export function keptCount(review: SetupReview): number {
  return (
    [...review.types, ...review.reuse, ...review.skills, ...review.formats].filter(
      (line) => line.kept,
    ).length +
    review.views.filter((line) => line.kept && viewAvailable(review, line)).length +
    review.widgets.filter((line) => line.kept && widgetAvailable(review, line)).length +
    review.actions.filter((line) => line.kept && actionAvailable(review, line)).length +
    review.automations.filter((line) => line.kept && automationAvailable(review, line)).length
  );
}

/** The space's training formats: the kept ones, in order. */
export function keptFormats(review: SetupReview): ExerciseKind[] {
  return review.formats.filter((line) => line.kept).map((line) => line.format);
}

/** The things to know created: kept, with a name. */
export function keptItems(line: SkillLine): string[] {
  return line.items
    .filter((item) => item.kept && item.label.trim() !== '')
    .map((item) => item.label.trim());
}

export function skillProblem(line: SkillLine): string | undefined {
  return line.title.trim() === '' ? spaceSetupText.skillTitleMissing : undefined;
}

/** « Partie de « Kana » · Après « Hiragana » · 3 choses à savoir »: links to skills left out go. */
export function skillSummary(review: SetupReview, line: SkillLine): string {
  const kept = new Map(
    review.skills
      .filter((other) => other.kept)
      .map((other) => [other.id, other.title.trim() || common.untitled]),
  );
  const parts: string[] = [];
  const parent = line.partOf ? kept.get(line.partOf) : undefined;
  if (parent) parts.push(spaceSetupText.partOf(parent));
  const before = line.after.flatMap((id) => {
    const title = kept.get(id);
    return title === undefined ? [] : [title];
  });
  if (before.length > 0) parts.push(spaceSetupText.after(before));
  parts.push(spaceSetupText.itemCount(keptItems(line).length));
  return parts.join(' · ');
}

/** The blocks of the template created: kept, their titles trimmed. */
export function keptBlocks(line: TypeLine): Block[] {
  return line.blocks
    .filter((item) => item.kept)
    .map(
      ({ block }) =>
        ({ ...block, config: { ...block.config, title: block.config.title.trim() } }) as Block,
    );
}

export function keptFields(line: TypeLine): FieldDef[] {
  return line.fields.filter((field) => field.kept).map((field) => field.def);
}

/** Same checks as the type editor, on what is kept: a name for each, distinct choices. */
export function typeProblems(line: TypeLine): DraftProblems {
  return draftProblems({ name: line.name, icon: '', fields: keptFields(line) });
}

export function viewProblem(line: ViewLine): string | undefined {
  return line.name.trim() === '' ? viewsText.problems.name : undefined;
}

export function hasProblems(review: SetupReview): boolean {
  return (
    review.types.some((line) => {
      if (!line.kept) return false;
      const problems = typeProblems(line);
      return problems.name !== undefined || problems.fields.size > 0;
    }) ||
    review.views.some(
      (line) => line.kept && viewAvailable(review, line) && viewProblem(line) !== undefined,
    ) ||
    review.skills.some((line) => line.kept && skillProblem(line) !== undefined)
  );
}

function number(value: number): string {
  return value.toLocaleString('fr-FR');
}

/**
 * « Nombre · bpm · de 40 à 240 », « Lien vers une fiche · Série »: what a field holds, as its kind
 * cannot change later. `targets`: the types a link to an entry may name.
 */
export function fieldSummary(def: FieldDef, targets?: ReadonlyMap<string, TypeTarget>): string {
  const parts: string[] = [fieldKindLabels[def.kind]];
  if (def.kind === 'entry_ref' && def.ref_type_id) {
    const target = targets?.get(def.ref_type_id);
    if (target) parts.push(target.name);
  }
  if (def.unit) parts.push(def.unit);
  if (def.min !== undefined && def.max !== undefined) {
    parts.push(spaceSetupText.between(number(def.min), number(def.max)));
  } else if (def.min !== undefined) {
    parts.push(spaceSetupText.atLeast(number(def.min)));
  } else if (def.max !== undefined) {
    parts.push(spaceSetupText.atMost(number(def.max)));
  }
  return parts.join(' · ');
}

/** A link to an entry of a new type left out: the field is not created. */
export function targetLeftOut(
  def: FieldDef,
  targets: ReadonlyMap<string, TypeTarget>,
): string | undefined {
  if (def.kind !== 'entry_ref' || !def.ref_type_id) return undefined;
  const target = targets.get(def.ref_type_id);
  return target && !target.kept ? spaceSetupText.targetLeftOut(target.name) : undefined;
}

/** The fields of the type a view shows, as they read now in the review. */
function viewFields(review: SetupReview, line: ViewLine): FieldDef[] {
  const created = review.types.find((candidate) => candidate.id === line.typeId);
  if (created) return keptFields(created);
  return review.reuse.find((candidate) => candidate.typeId === line.typeId)?.fields ?? [];
}

/** « Tableau · Exercice · regroupée par statut · triée par tempo, décroissant · 1 filtre ». */
export function viewSummary(
  review: SetupReview,
  line: ViewLine,
  targets: ReadonlyMap<string, TypeTarget>,
): string {
  const fields = viewFields(review, line);
  const label = (key: string): string | undefined => {
    if (key === PICTURE_COVER) return viewsText.pictureCover;
    if (isBuiltInKey(key)) return viewsText.columns[key];
    const def = fields.find((candidate) => candidate.key === key);
    return def ? def.label.trim() || fieldKindLabels[def.kind] : undefined;
  };
  const { config } = line;
  const parts: string[] = [viewsText.layouts[line.layout]];
  const typeName = targets.get(line.typeId)?.name;
  if (typeName) parts.push(typeName);
  const group = config.group_by ? label(config.group_by) : undefined;
  if (group) parts.push(viewsText.groupedBy(group));
  const sort = config.sort ? label(config.sort.key) : undefined;
  if (sort && config.sort) {
    const sorted = viewsText.sortedBy(sort, config.sort.dir === 'desc');
    parts.push(sorted.charAt(0).toLowerCase() + sorted.slice(1));
  }
  const filters = config.filters.filter((filter) => label(filter.key) !== undefined).length;
  if (filters > 0) parts.push(viewsText.filterCount(filters));
  const cover = config.cover ? label(config.cover) : undefined;
  if (line.layout === 'gallery' && cover) parts.push(spaceSetupText.coverBy(cover));
  const date = config.date_by ? label(config.date_by) : undefined;
  if ((line.layout === 'timeline' || line.layout === 'calendar') && date) {
    parts.push(viewsText.datedBy(date));
  }
  return parts.join(' · ');
}

/** The field as created: names trimmed, keys and choice values made from the final names. */
function finalField(def: FieldDef, key: string): { field: FieldDef; values: Map<string, string> } {
  const field: FieldDef = { ...def, key, label: def.label.trim() };
  const values = new Map<string, string>();
  if (def.options) {
    const taken: string[] = [];
    field.options = def.options.map((option) => {
      const value = keyFromLabel(option.label, taken, 'choix');
      taken.push(value);
      values.set(option.value, value);
      return { value, label: option.label.trim() };
    });
  }
  return { field, values };
}

/** How the keys and choices of a new type change at its creation; null for a field left out. */
interface Renames {
  keys: Map<string, string>;
  values: Map<string, Map<string, string>>;
}

/** A view's settings with the final keys and choices of its type; what is left out goes. */
function renamedConfig(config: ViewConfig, renames: Renames | undefined): ViewConfig {
  if (!renames) return config;
  const key = (old: string): string | undefined =>
    isBuiltInKey(old) || old === PICTURE_COVER ? old : renames.keys.get(old);
  const sortKey = config.sort ? key(config.sort.key) : undefined;
  const filters = config.filters.flatMap((filter): ViewFilter[] => {
    const next = key(filter.key);
    if (next === undefined) return [];
    if (!Array.isArray(filter.value)) return [{ ...filter, key: next }];
    const values = renames.values.get(filter.key);
    const value = filter.value.flatMap((old) => {
      const renamed = values?.get(old);
      return renamed === undefined ? [] : [renamed];
    });
    return value.length > 0 ? [{ ...filter, key: next, value }] : [];
  });
  const hidden = config.hidden.flatMap((old) => {
    const next = key(old);
    return next === undefined ? [] : [next];
  });
  return {
    sort: config.sort && sortKey ? { ...config.sort, key: sortKey } : null,
    filters,
    group_by: config.group_by ? (key(config.group_by) ?? null) : null,
    hidden,
    cover: config.cover ? (key(config.cover) ?? PICTURE_COVER) : null,
    ...(config.date_by && { date_by: key(config.date_by) ?? '$created' }),
  };
}

/**
 * What the validation creates: the kept types with their kept fields, under new ids, the kept old
 * types, and the kept views of kept types. A link to a new type left out is not created, and the
 * views follow the fields renamed or left out.
 */
export function creationOf(
  review: SetupReview,
  newId: () => string = () => crypto.randomUUID(),
): Omit<NewSpaceWithTypes, 'space'> & {
  dashboard: Widget[];
  actions: NewSpaceAction[];
  automations: NewSpaceAutomation[];
} {
  const kept = review.types.filter((line) => line.kept);
  const ids = new Map(kept.map((line) => [line.id, newId()]));
  const left = new Set(review.types.filter((line) => !line.kept).map((line) => line.id));
  const renames = new Map<string, Renames>();

  const types = kept.map((line): TypeInput & { id: string } => {
    const keys: string[] = [];
    const rename: Renames = { keys: new Map(), values: new Map() };
    const fields = keptFields(line).flatMap((def) => {
      if (def.kind === 'entry_ref' && def.ref_type_id && left.has(def.ref_type_id)) return [];
      const key = keyFromLabel(def.label, keys);
      keys.push(key);
      const { field, values } = finalField(def, key);
      if (field.ref_type_id) field.ref_type_id = ids.get(field.ref_type_id) ?? field.ref_type_id;
      rename.keys.set(def.key, key);
      rename.values.set(def.key, values);
      return [field];
    });
    renames.set(line.id, rename);
    return {
      id: ids.get(line.id) ?? line.id,
      name: line.name.trim(),
      icon: line.icon,
      fields,
      template: templateDoc(keptBlocks(line)),
    };
  });

  const keptSkills = new Set(review.skills.filter((line) => line.kept).map((line) => line.id));
  const skills = review.skills
    .filter((line) => line.kept)
    .map((line): NewSpaceSkill => ({
      id: line.id,
      title: line.title.trim(),
      items: keptItems(line),
      partOf: line.partOf && keptSkills.has(line.partOf) ? line.partOf : null,
      after: line.after.filter((id) => keptSkills.has(id)),
    }));

  // The widgets follow their type's new id and its fields renamed; one on a field left out counts.
  const dashboard = review.widgets
    .filter((line) => line.kept && widgetAvailable(review, line))
    .map(({ widget }): Widget => {
      const rename = renames.get(widget.source);
      if (!rename) return widget;
      const measure = widget.measure.startsWith('$')
        ? widget.measure
        : (rename.keys.get(widget.measure) ?? COUNT_MEASURE);
      const dateBy = widget.date_by.startsWith('$')
        ? widget.date_by
        : (rename.keys.get(widget.date_by) ?? '$created');
      return {
        ...widget,
        source: ids.get(widget.source) ?? widget.source,
        measure,
        date_by: dateBy,
      };
    });

  // The actions follow their type's new id.
  const actions = review.actions
    .filter((line) => line.kept && actionAvailable(review, line))
    .map(({ action }): NewSpaceAction => ({
      name: action.name,
      instruction: action.instruction,
      target: action.target,
      type_id: action.type_id === null ? null : (ids.get(action.type_id) ?? action.type_id),
      period_days: action.period_days,
      knowledge: action.knowledge,
      output: action.output,
    }));

  // The automations follow their type's new id, its fields and choices renamed; one whose field
  // was left out, or no longer holds its values, goes.
  const finalTypes = new Map(types.map((type) => [type.id, type]));
  const automations = review.automations
    .filter((line) => line.kept && automationAvailable(review, line))
    .flatMap(({ rule }): NewSpaceAutomation[] => {
      const rename = renames.get(rule.type_id);
      if (!rename) return [{ ...rule }];
      const typeId = ids.get(rule.type_id) ?? rule.type_id;
      const valueOf = <T>(key: string | null, value: T): T | string =>
        typeof value === 'string' && key !== null
          ? (rename.values.get(key)?.get(value) ?? value)
          : value;
      const whenField = rule.when_field === null ? null : rename.keys.get(rule.when_field);
      const field = rename.keys.get(rule.field);
      if (whenField === undefined || field === undefined) return [];
      const draft = automationDraftSchema.safeParse({
        type_id: typeId,
        trigger: rule.trigger,
        when_field: whenField,
        when_value: valueOf(rule.when_field, rule.when_value),
        field,
        value: valueOf(rule.field, rule.value),
        only_from: rule.only_from?.map((value) => valueOf(rule.field, value)) ?? null,
      });
      const type = finalTypes.get(typeId);
      return draft.success &&
        type &&
        checkAutomation(draft.data, { id: typeId, system_kind: null, fields: type.fields })
        ? [draft.data]
        : [];
    });

  return {
    dashboard,
    actions,
    automations,
    skills,
    types,
    typeIds: review.reuse.filter((line) => line.kept).map((line) => line.typeId),
    views: review.views
      .filter((line) => line.kept && viewAvailable(review, line))
      .map((line) => ({
        typeId: ids.get(line.typeId) ?? line.typeId,
        name: line.name.trim(),
        layout: line.layout,
        config: renamedConfig(line.config, renames.get(line.typeId)),
      })),
  };
}
