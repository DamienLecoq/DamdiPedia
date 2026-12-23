import { z } from 'zod';
import type { DocNode } from './content';
import { readSongSections, sectionLine } from './music';

/**
 * General blocks of the content (spec 10.4): a table, sections, steps. They serve every domain:
 * the AI chooses the blocks of a type and sets them for its domain, in the type's template; the
 * code knows no domain. Each block is one node of the document (`configBlock`), with its settings
 * (`config`, set by the AI or the type editor) and what the user filled in (`data`). Shared by the
 * app, the `api` Worker and the export.
 */

export const BLOCK_NODE = 'configBlock';

export const BLOCK_KINDS = ['table', 'sections', 'steps'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export const COLUMN_KINDS = ['text', 'number', 'checkbox'] as const;
export type ColumnKind = (typeof COLUMN_KINDS)[number];

export const BLOCK_LIMITS = {
  title: 80,
  label: 40,
  unit: 20,
  columns: 8,
  rows: 100,
  cell: 500,
  sections: 30,
  name: 60,
  line: 500,
  text: 5000,
  repeat: 16,
  steps: 50,
  step: 1000,
  minutes: 24 * 60,
  /** Blocks of a template, as the AI proposes them. */
  perTemplate: 6,
} as const;

const title = z.string().trim().max(BLOCK_LIMITS.title).catch('');
const label = z.string().trim().max(BLOCK_LIMITS.label);
const optionalLabel = label.nullable().catch(null);

export const columnSchema = z.object({
  id: z.string().min(1).max(40),
  label: label.catch(''),
  kind: z.enum(COLUMN_KINDS).catch('text'),
  unit: z.string().trim().max(BLOCK_LIMITS.unit).nullable().catch(null),
});
export type Column = z.infer<typeof columnSchema>;

export type Cell = string | number | boolean;
const cellSchema = z.union([z.string().max(BLOCK_LIMITS.cell), z.number().finite(), z.boolean()]);

export const tableConfigSchema = z.object({
  title,
  columns: z.array(columnSchema).max(BLOCK_LIMITS.columns).catch([]),
});
export const tableDataSchema = z.object({
  /** One object per row, its cells by column id. */
  rows: z.array(z.record(z.string(), cellSchema).catch({})).max(BLOCK_LIMITS.rows).catch([]),
});

export const sectionSchema = z.object({
  name: z.string().max(BLOCK_LIMITS.name).catch(''),
  line: z.string().max(BLOCK_LIMITS.line).catch(''),
  text: z.string().max(BLOCK_LIMITS.text).catch(''),
  repeat: z.number().int().min(1).max(BLOCK_LIMITS.repeat).catch(1),
});
export type Section = z.infer<typeof sectionSchema>;

export const sectionsConfigSchema = z.object({
  title,
  /** The name of the short line of each section ("Accords", "Rythme"), or null without one. */
  line_label: optionalLabel,
  /** The name of the text of each section ("Paroles", "Remarques"), or null without one. */
  text_label: optionalLabel,
  /** Whether a section is played or done several times (×2). */
  repeats: z.boolean().catch(false),
});
export const sectionsDataSchema = z.object({
  sections: z.array(sectionSchema).max(BLOCK_LIMITS.sections).catch([]),
});

export const stepSchema = z.object({
  text: z.string().max(BLOCK_LIMITS.step).catch(''),
  minutes: z.number().min(0).max(BLOCK_LIMITS.minutes).nullable().catch(null),
  done: z.boolean().catch(false),
});
export type Step = z.infer<typeof stepSchema>;

export const stepsConfigSchema = z.object({
  title,
  /** Whether each step has a duration, with the total shown. No timer (spec P2). */
  durations: z.boolean().catch(false),
});
export const stepsDataSchema = z.object({
  steps: z.array(stepSchema).max(BLOCK_LIMITS.steps).catch([]),
});

export type TableConfig = z.infer<typeof tableConfigSchema>;
export type TableData = z.infer<typeof tableDataSchema>;
export type SectionsConfig = z.infer<typeof sectionsConfigSchema>;
export type SectionsData = z.infer<typeof sectionsDataSchema>;
export type StepsConfig = z.infer<typeof stepsConfigSchema>;
export type StepsData = z.infer<typeof stepsDataSchema>;

/** A block, checked: what a proposal or a template holds. */
export const blockSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('table'), config: tableConfigSchema, data: tableDataSchema }),
  z.object({ kind: z.literal('sections'), config: sectionsConfigSchema, data: sectionsDataSchema }),
  z.object({ kind: z.literal('steps'), config: stepsConfigSchema, data: stepsDataSchema }),
]);

export type Block =
  | { kind: 'table'; config: TableConfig; data: TableData }
  | { kind: 'sections'; config: SectionsConfig; data: SectionsData }
  | { kind: 'steps'; config: StepsConfig; data: StepsData };

/** The attributes of a block node as stored in a document. */
export interface BlockAttrs {
  kind: BlockKind;
  config: Record<string, unknown>;
  data: Record<string, unknown>;
}

function parsed<T>(schema: z.ZodType<T>, value: unknown, fallback: T): T {
  const result = schema.safeParse(value ?? {});
  return result.success ? result.data : fallback;
}

/** A block from the attributes of its node, damaged parts left out; null for an unknown kind. */
export function readBlock(attrs: unknown): Block | null {
  if (typeof attrs !== 'object' || attrs === null) return null;
  const { kind, config, data } = attrs as Record<string, unknown>;
  switch (kind) {
    case 'table': {
      const settings = parsed(tableConfigSchema, config, { title: '', columns: [] });
      // Column ids are unique: a repeat is dropped.
      const seen = new Set<string>();
      settings.columns = settings.columns.filter((column) => {
        if (seen.has(column.id)) return false;
        seen.add(column.id);
        return true;
      });
      return { kind, config: settings, data: parsed(tableDataSchema, data, { rows: [] }) };
    }
    case 'sections':
      return {
        kind,
        config: parsed(sectionsConfigSchema, config, {
          title: '',
          line_label: null,
          text_label: null,
          repeats: false,
        }),
        data: parsed(sectionsDataSchema, data, { sections: [] }),
      };
    case 'steps':
      return {
        kind,
        config: parsed(stepsConfigSchema, config, { title: '', durations: false }),
        data: parsed(stepsDataSchema, data, { steps: [] }),
      };
    default:
      return null;
  }
}

export function blockAttrs(block: Block): BlockAttrs {
  return {
    kind: block.kind,
    config: block.config,
    data: block.data,
  };
}

export function blockNode(block: Block): DocNode {
  return { type: BLOCK_NODE, attrs: blockAttrs(block) as unknown as Record<string, unknown> };
}

/** A column id from its label, unique among `taken`: "quantite", "quantite-2". */
export function columnId(text: string, taken: readonly string[]): string {
  const base =
    text
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 30) || 'colonne';
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) id = `${base}-${n}`;
  return id;
}

/** A cell as text: a number with its unit, a checkbox as ✓, nothing as an empty text. */
export function cellText(column: Column, value: Cell | undefined): string {
  if (value === undefined || value === '') return '';
  if (column.kind === 'checkbox') return value === true ? '✓' : '';
  if (column.kind === 'number' && typeof value === 'number') {
    const number = String(value).replace('.', ',');
    return column.unit ? `${number} ${column.unit}` : number;
  }
  return String(value);
}

/** The total of the durations of the steps, in minutes. */
export function totalMinutes(steps: readonly Step[]): number {
  return steps.reduce((sum, step) => sum + (step.minutes ?? 0), 0);
}

/** "1 h 15", "45 min". */
export function minutesText(minutes: number): string {
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded} min`;
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, '0')}`;
}

export function sectionHeading(section: Section, repeats: boolean): string {
  const name = section.name.trim();
  return repeats && section.repeat > 1 ? `${name} ×${section.repeat}`.trim() : name;
}

function filledRows(block: Extract<Block, { kind: 'table' }>): Array<Record<string, Cell>> {
  return block.data.rows.filter((row) =>
    block.config.columns.some((column) => cellText(column, row[column.id]) !== ''),
  );
}

/**
 * The plain text of a block, one line per row, section or step, for search and the AI. The title
 * and the names of empty parts say nothing about the entry: only what is filled counts.
 */
export function blockToText(block: Block): string {
  const lines: string[] = [];
  switch (block.kind) {
    case 'table':
      for (const row of filledRows(block)) {
        lines.push(
          block.config.columns
            .map((column) => cellText(column, row[column.id]))
            .filter((text) => text !== '')
            .join(' | '),
        );
      }
      break;
    case 'sections':
      for (const section of block.data.sections) {
        const line = section.line.trim();
        const text = section.text.trim();
        if (!line && !text) continue;
        lines.push(sectionHeading(section, block.config.repeats));
        if (line) lines.push(line);
        if (text) lines.push(text);
      }
      break;
    case 'steps':
      block.data.steps.forEach((step) => {
        const text = step.text.trim();
        if (text) lines.push(text);
      });
      break;
  }
  if (lines.length > 0 && block.config.title) lines.unshift(block.config.title);
  return lines.filter((line) => line !== '').join('\n');
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

/** A block in Markdown, for the export (spec 8.8): a table, headings and text, a numbered list. */
export function blockToMarkdown(block: Block): string {
  const parts: string[] = [];
  if (block.config.title) parts.push(`**${block.config.title}**`);
  switch (block.kind) {
    case 'table': {
      const { columns } = block.config;
      const rows = filledRows(block);
      if (columns.length === 0) break;
      const head = columns.map((column) =>
        escapeCell(column.unit ? `${column.label} (${column.unit})` : column.label),
      );
      parts.push(
        [
          `| ${head.join(' | ')} |`,
          `| ${columns.map(() => '---').join(' | ')} |`,
          ...rows.map(
            (row) =>
              `| ${columns
                .map((column) =>
                  escapeCell(
                    column.kind === 'number'
                      ? String(row[column.id] ?? '')
                      : cellText(column, row[column.id]),
                  ),
                )
                .join(' | ')} |`,
          ),
        ].join('\n'),
      );
      break;
    }
    case 'sections':
      for (const section of block.data.sections) {
        const lines = [`*${sectionHeading(section, block.config.repeats) || '—'}*`];
        if (section.line.trim()) lines.push(`\`${section.line.trim()}\``);
        if (section.text.trim()) lines.push(section.text.trim().replace(/\n/g, '  \n'));
        parts.push(lines.join('  \n'));
      }
      break;
    case 'steps': {
      const steps = block.data.steps.filter((step) => step.text.trim() !== '');
      parts.push(
        steps
          .map((step, index) => {
            const time =
              block.config.durations && step.minutes ? ` (${minutesText(step.minutes)})` : '';
            return `${index + 1}. ${step.done ? '~~' : ''}${step.text.trim()}${step.done ? '~~' : ''}${time}`;
          })
          .join('\n'),
      );
      if (block.config.durations && totalMinutes(steps) > 0) {
        parts.push(`Total : ${minutesText(totalMinutes(steps))}`);
      }
      break;
    }
  }
  return parts.filter((part) => part !== '').join('\n\n');
}

/**
 * A document as this version reads it: song grids of step 6, lot 2, become sections blocks (a
 * line for the chords, a text for the lyrics), so that an older entry still opens. Returns the
 * same object when nothing changes.
 */
export function upgradeDoc<T>(doc: T): T {
  const visit = (node: unknown): unknown => {
    if (typeof node !== 'object' || node === null) return node;
    const current = node as DocNode;
    if (current.type === 'songGrid') {
      return blockNode({
        kind: 'sections',
        config: { title: '', line_label: 'Accords', text_label: 'Paroles', repeats: true },
        data: {
          sections: readSongSections(current.attrs?.sections).map((section) => ({
            name: section.name,
            line: section.chords,
            text: section.lyrics,
            repeat: section.repeat,
          })),
        },
      });
    }
    if (!Array.isArray(current.content)) return node;
    let changed = false;
    const content = current.content.map((child) => {
      const next = visit(child);
      if (next !== child) changed = true;
      return next as DocNode;
    });
    return changed ? { ...current, content } : node;
  };
  return visit(doc) as T;
}

/** The text of an old song grid, kept for documents not opened since lot 2. */
export function songGridText(attrs: unknown): string {
  const sections = readSongSections((attrs as { sections?: unknown } | undefined)?.sections);
  return sections
    .flatMap((section) => [sectionLine(section), section.lyrics.trim()])
    .filter((line) => line !== '')
    .join('\n');
}

/** The blocks of a document, in order: what a template brings to a new entry. */
export function docBlocks(doc: unknown): Block[] {
  const found: Block[] = [];
  const visit = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) return;
    const current = node as DocNode;
    if (current.type === BLOCK_NODE) {
      const block = readBlock(current.attrs);
      if (block) found.push(block);
      return;
    }
    if (Array.isArray(current.content)) current.content.forEach(visit);
  };
  visit(doc);
  return found;
}

/** A template from blocks: each block, then an empty paragraph to write after them. */
export function templateDoc(blocks: readonly Block[]): DocNode | null {
  if (blocks.length === 0) return null;
  return { type: 'doc', content: [...blocks.map(blockNode), { type: 'paragraph' }] };
}

/**
 * The content of an entry created from a capture (step 6, lot 3): the captured text first, then
 * the blocks of its type's template. Like the database's apply_proposal.
 */
export function contentWithTemplate(
  content: DocNode | null,
  template: DocNode | null,
): DocNode | null {
  if (!template || !Array.isArray(template.content)) return content;
  if (!content || !Array.isArray(content.content))
    return content ?? (JSON.parse(JSON.stringify(template)) as DocNode);
  return {
    ...content,
    content: [...content.content, ...(JSON.parse(JSON.stringify(template.content)) as DocNode[])],
  };
}

/** Whether a document is a template: a doc with at least one node. */
export function isTemplateDoc(value: unknown): value is DocNode {
  if (typeof value !== 'object' || value === null) return false;
  const doc = value as DocNode;
  return doc.type === 'doc' && Array.isArray(doc.content) && doc.content.length > 0;
}
