import { z } from 'zod';
import type { DocNode } from './content';
import { readSongSections, sectionLine } from './music';

/**
 * General blocks of the content (spec 10.4): a table, sections, steps, a grid, a notation. They serve every domain:
 * the AI chooses the blocks of a type and sets them for its domain, in the type's template; the
 * code knows no domain. Each block is one node of the document (`configBlock`), with its settings
 * (`config`, set by the AI or the type editor) and what the user filled in (`data`). Shared by the
 * app, the `api` Worker and the export.
 */

export const BLOCK_NODE = 'configBlock';

export const BLOCK_KINDS = ['table', 'sections', 'steps', 'grid', 'notation'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export const COLUMN_KINDS = ['text', 'number', 'checkbox'] as const;
export type ColumnKind = (typeof COLUMN_KINDS)[number];

/**
 * The sounds of a grid's lines, synthesized in the browser: low (a deep thump), snap (a short
 * burst of noise), high (a tick of high noise), tone (a short note). None: a silent line.
 */
export const GRID_SOUNDS = ['low', 'snap', 'high', 'tone'] as const;
export type GridSound = (typeof GRID_SOUNDS)[number];

/** How a grid's cells are counted: by beats (1, 2, 3, 4 over each group) or by days. */
export const GRID_COUNTS = ['beats', 'days'] as const;
export type GridCount = (typeof GRID_COUNTS)[number];

/**
 * The formats of a notation: a score (ABC notation), a formula (LaTeX, shown by KaTeX), a diagram
 * (Mermaid), chords shown as diagrams, text in a fixed-width font (a tablature).
 */
export const NOTATION_FORMATS = ['score', 'formula', 'diagram', 'chords', 'monospace'] as const;
export type NotationFormat = (typeof NOTATION_FORMATS)[number];

/** The instruments of chord diagrams. */
export const CHORD_INSTRUMENTS = ['guitar', 'ukulele', 'keyboard'] as const;
export type ChordInstrument = (typeof CHORD_INSTRUMENTS)[number];

/** The days of a grid counted by days, a week from Monday. */
export const GRID_DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] as const;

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
  gridRows: 12,
  cells: 64,
  group: 16,
  tempoMin: 30,
  tempoMax: 300,
  notation: 20000,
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

export const gridRowSchema = z.object({
  id: z.string().min(1).max(40),
  label: label.catch(''),
  sound: z.enum(GRID_SOUNDS).nullable().catch(null),
});
export type GridRow = z.infer<typeof gridRowSchema>;

export const gridConfigSchema = z.object({
  title,
  rows: z.array(gridRowSchema).max(BLOCK_LIMITS.gridRows).catch([]),
  /** The number of cells of each line. */
  cells: z.number().int().min(1).max(BLOCK_LIMITS.cells).catch(16),
  /** Cells by group: a beat (4 sixteenths), a week (7 days). */
  group: z.number().int().min(1).max(BLOCK_LIMITS.group).catch(4),
  count: z.enum(GRID_COUNTS).catch('beats'),
});
export const gridDataSchema = z.object({
  /** Beats a minute, when the grid is listened to: a beat is a group of cells. */
  tempo: z.number().int().min(BLOCK_LIMITS.tempoMin).max(BLOCK_LIMITS.tempoMax).catch(90),
  /** The cells checked on each line, by line id: their indexes, from 0. */
  on: z
    .record(
      z.string(),
      z
        .array(
          z
            .number()
            .int()
            .min(0)
            .max(BLOCK_LIMITS.cells - 1),
        )
        .catch([]),
    )
    .catch({}),
});

export const notationConfigSchema = z.object({
  title,
  format: z.enum(NOTATION_FORMATS).catch('monospace'),
  /** For chords: the instrument of the diagrams. */
  instrument: z.enum(CHORD_INSTRUMENTS).catch('guitar'),
});
export const notationDataSchema = z.object({
  text: z.string().max(BLOCK_LIMITS.notation).catch(''),
});

export type TableConfig = z.infer<typeof tableConfigSchema>;
export type TableData = z.infer<typeof tableDataSchema>;
export type SectionsConfig = z.infer<typeof sectionsConfigSchema>;
export type SectionsData = z.infer<typeof sectionsDataSchema>;
export type StepsConfig = z.infer<typeof stepsConfigSchema>;
export type StepsData = z.infer<typeof stepsDataSchema>;
export type GridConfig = z.infer<typeof gridConfigSchema>;
export type GridData = z.infer<typeof gridDataSchema>;
export type NotationConfig = z.infer<typeof notationConfigSchema>;
export type NotationData = z.infer<typeof notationDataSchema>;

/** A block, checked: what a proposal or a template holds. */
export const blockSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('table'), config: tableConfigSchema, data: tableDataSchema }),
  z.object({ kind: z.literal('sections'), config: sectionsConfigSchema, data: sectionsDataSchema }),
  z.object({ kind: z.literal('steps'), config: stepsConfigSchema, data: stepsDataSchema }),
  z.object({ kind: z.literal('grid'), config: gridConfigSchema, data: gridDataSchema }),
  z.object({ kind: z.literal('notation'), config: notationConfigSchema, data: notationDataSchema }),
]);

export type Block =
  | { kind: 'table'; config: TableConfig; data: TableData }
  | { kind: 'sections'; config: SectionsConfig; data: SectionsData }
  | { kind: 'steps'; config: StepsConfig; data: StepsData }
  | { kind: 'grid'; config: GridConfig; data: GridData }
  | { kind: 'notation'; config: NotationConfig; data: NotationData };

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
    case 'grid': {
      const settings = parsed(gridConfigSchema, config, {
        title: '',
        rows: [],
        cells: 16,
        group: 4,
        count: 'beats',
      });
      const seen = new Set<string>();
      settings.rows = settings.rows.filter((row) => {
        if (seen.has(row.id)) return false;
        seen.add(row.id);
        return true;
      });
      const filled = parsed(gridDataSchema, data, { tempo: 90, on: {} });
      // Only the cells of lines that exist, inside the grid, once each, in order.
      const on: Record<string, number[]> = {};
      for (const row of settings.rows) {
        const cells = [...new Set(filled.on[row.id] ?? [])]
          .filter((index) => index < settings.cells)
          .sort((a, b) => a - b);
        if (cells.length > 0) on[row.id] = cells;
      }
      return { kind, config: settings, data: { tempo: filled.tempo, on } };
    }
    case 'notation':
      return {
        kind,
        config: parsed(notationConfigSchema, config, {
          title: '',
          format: 'monospace',
          instrument: 'guitar',
        }),
        data: parsed(notationDataSchema, data, { text: '' }),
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

type GridBlock = Extract<Block, { kind: 'grid' }>;

/** Whether a cell of a grid is checked. */
export function gridCellOn(block: GridBlock, rowId: string, index: number): boolean {
  return block.data.on[rowId]?.includes(index) ?? false;
}

/** The grid with a cell checked or unchecked. */
export function toggleGridCell(block: GridBlock, rowId: string, index: number): GridBlock {
  const cells = block.data.on[rowId] ?? [];
  const next = cells.includes(index)
    ? cells.filter((cell) => cell !== index)
    : [...cells, index].sort((a, b) => a - b);
  const on = { ...block.data.on, [rowId]: next };
  if (next.length === 0) delete on[rowId];
  return { ...block, data: { ...block.data, on } };
}

/** Whether a grid can be listened to: one of its lines has a sound. */
export function gridHasSound(block: GridBlock): boolean {
  return block.config.rows.some((row) => row.sound !== null);
}

/** What counts a cell: "1" over the first cell of each group of beats, "Lun"… for days. */
export function gridCellLabel(block: GridBlock, index: number): string {
  if (block.config.count === 'days') return GRID_DAYS[index % GRID_DAYS.length] ?? '';
  return index % block.config.group === 0 ? String(index / block.config.group + 1) : '';
}

/** A line of a grid as text: "x--- x---" by groups of beats, "Lun, Mer" for days. */
export function gridLineText(block: GridBlock, row: GridRow): string {
  const cells = block.data.on[row.id] ?? [];
  if (block.config.count === 'days') {
    return cells.map((index) => gridCellLabel(block, index)).join(', ');
  }
  let text = '';
  for (let index = 0; index < block.config.cells; index += 1) {
    if (index > 0 && index % block.config.group === 0) text += ' ';
    text += cells.includes(index) ? 'x' : '-';
  }
  return text;
}

function filledGridRows(block: GridBlock): GridRow[] {
  return block.config.rows.filter((row) => (block.data.on[row.id] ?? []).length > 0);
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
    case 'grid':
      for (const row of filledGridRows(block)) {
        lines.push(`${row.label} : ${gridLineText(block, row)}`);
      }
      break;
    case 'notation':
      if (block.data.text.trim()) lines.push(block.data.text.trim());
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
    case 'grid': {
      const rows = filledGridRows(block);
      if (rows.length === 0) break;
      if (block.config.count === 'days') {
        parts.push(rows.map((row) => `- ${row.label} : ${gridLineText(block, row)}`).join('\n'));
        break;
      }
      const width = Math.max(...rows.map((row) => row.label.length));
      const lines = rows.map((row) => `${row.label.padEnd(width)} | ${gridLineText(block, row)}`);
      const tempo = gridHasSound(block) ? `\n\n${block.data.tempo} bpm` : '';
      parts.push(`\`\`\`\n${lines.join('\n')}\n\`\`\`${tempo}`);
      break;
    }
    case 'notation': {
      const text = block.data.text.replace(/\s+$/, '');
      if (!text.trim()) break;
      if (block.config.format === 'formula') {
        parts.push(`$$\n${text}\n$$`);
      } else if (block.config.format === 'chords') {
        parts.push(text);
      } else {
        const language = { score: 'abc', diagram: 'mermaid', monospace: '' }[block.config.format];
        const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
        const fence = '`'.repeat(Math.max(3, longest + 1));
        parts.push(`${fence}${language}\n${text}\n${fence}`);
      }
      break;
    }
  }
  return parts.filter((part) => part !== '').join('\n\n');
}

/**
 * A document as this version reads it: song grids of step 6, lot 2, become sections blocks (a
 * line for the chords, a text for the lyrics), and text in a fixed-width font becomes a notation
 * block of that format, so that an older entry still opens. Returns the same object when nothing
 * changes.
 */
export function upgradeDoc<T>(doc: T): T {
  const visit = (node: unknown): unknown => {
    if (typeof node !== 'object' || node === null) return node;
    const current = node as DocNode;
    if (current.type === 'tablature') {
      const text = (current.content ?? [])
        .map((child) => (typeof child.text === 'string' ? child.text : ''))
        .join('');
      return blockNode({
        kind: 'notation',
        config: { title: '', format: 'monospace', instrument: 'guitar' },
        data: { text: text.slice(0, BLOCK_LIMITS.notation) },
      });
    }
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
