/**
 * Export of all of an account's data (spec 13, P10): the "Tout exporter" ZIP of the app and the
 * daily backup build the same tree from the same rows.
 *
 * - `data.json`: every row of every table, for a restore or an import;
 * - `fiches/<espace>/<titre>.md`: one Markdown file per entry, its fields in a YAML header, readable
 *   without the app (Obsidian, VS Code, GitHub). Its files sit in a folder of the same name;
 * - `journal/`: the sessions, and for each year the marks and words of its days, `corbeille/`: the
 *   entries in the trash.
 *
 * The French words of the export live here and not in the app's texts: the backup, which runs
 * outside the app, writes them too.
 */
import { textToDoc, type DocNode } from './content';
import { formatDuration, parseFieldDefs, readFieldValue, type FieldDef } from './fields';
import { readSongSections } from './music';
import { BLOCK_NODE, blockToMarkdown, readBlock } from './blocks';

/** Tables of an account, in an order that a restore can insert them in. */
export const EXPORT_TABLES = [
  'profiles',
  'user_settings',
  'ai_profile',
  'spaces',
  'entry_types',
  'type_spaces',
  'entries',
  'entry_spaces',
  'relations',
  'skill_items',
  'skill_item_resources',
  'entry_versions',
  'entry_changes',
  'files',
  'file_pages',
  'transcripts',
  'transcript_segments',
  'training_items',
  'views',
  'tierlist_placements',
  'dashboards',
  'ai_actions',
  'automations',
  'day_notes',
  'captures',
  'ai_proposals',
  'ai_usage',
  'link_previews',
] as const;
export type ExportTable = (typeof EXPORT_TABLES)[number];
export type ExportRow = Record<string, unknown>;
export type ExportTables = Record<ExportTable, ExportRow[]>;

/** The column holding a row's owner, and the columns that order the rows (to read them in pages). */
export const EXPORT_TABLE_KEYS: Record<ExportTable, { owner: string; order: readonly string[] }> = {
  profiles: { owner: 'id', order: ['id'] },
  user_settings: { owner: 'owner_id', order: ['owner_id'] },
  ai_profile: { owner: 'owner_id', order: ['owner_id'] },
  spaces: { owner: 'owner_id', order: ['id'] },
  entry_types: { owner: 'owner_id', order: ['id'] },
  type_spaces: { owner: 'owner_id', order: ['type_id', 'space_id'] },
  entries: { owner: 'owner_id', order: ['id'] },
  entry_spaces: { owner: 'owner_id', order: ['entry_id', 'space_id'] },
  relations: { owner: 'owner_id', order: ['id'] },
  skill_items: { owner: 'owner_id', order: ['id'] },
  skill_item_resources: { owner: 'owner_id', order: ['id'] },
  entry_versions: { owner: 'owner_id', order: ['id'] },
  entry_changes: { owner: 'owner_id', order: ['id'] },
  files: { owner: 'owner_id', order: ['id'] },
  file_pages: { owner: 'owner_id', order: ['file_id', 'page'] },
  transcripts: { owner: 'owner_id', order: ['id'] },
  transcript_segments: { owner: 'owner_id', order: ['transcript_id', 'start_s', 'id'] },
  training_items: { owner: 'owner_id', order: ['id'] },
  views: { owner: 'owner_id', order: ['id'] },
  tierlist_placements: { owner: 'owner_id', order: ['view_id', 'entry_id'] },
  dashboards: { owner: 'owner_id', order: ['id'] },
  ai_actions: { owner: 'owner_id', order: ['id'] },
  automations: { owner: 'owner_id', order: ['id'] },
  day_notes: { owner: 'owner_id', order: ['day'] },
  captures: { owner: 'owner_id', order: ['id'] },
  ai_proposals: { owner: 'owner_id', order: ['id'] },
  ai_usage: { owner: 'owner_id', order: ['id'] },
  link_previews: { owner: 'owner_id', order: ['id'] },
};

/** Rows read per call: the API of the base returns at most 1000. */
export const EXPORT_PAGE_SIZE = 1000;

/** Columns the base computes itself (search vectors): left out. */
const GENERATED_COLUMNS = ['search'];

/** A row as exported: without the columns the base computes. */
export function exportRow(row: ExportRow): ExportRow {
  const copy = { ...row };
  for (const column of GENERATED_COLUMNS) delete copy[column];
  return copy;
}

export function emptyExportTables(): ExportTables {
  return Object.fromEntries(EXPORT_TABLES.map((table) => [table, []])) as unknown as ExportTables;
}

/** Version of the tree and of `data.json`. */
export const EXPORT_FORMAT_VERSION = 1;

export const EXPORT_TEXT = {
  noSpace: 'Sans espace',
  journal: 'journal',
  entries: 'fiches',
  trash: 'corbeille',
  /** The files of the captures not filed yet (step 12). */
  pending: 'à ranger',
  untitled: 'Sans titre',
  session: 'Séance',
  sessionOf: (day: string) => `Séance du ${day.split('-').reverse().join('/')}`,
  /** The marks and words of the days (step 14), a file per year. */
  days: (year: string) => `Journées ${year}`,
  dayHeading: (day: string, rating: number | null) =>
    [
      day.split('-').reverse().join('/'),
      ...(rating === null ? [] : [`${'★'.repeat(rating)}${'☆'.repeat(5 - rating)}`]),
    ].join(' '),
  file: 'fichier',
  rawText: 'Texte d’origine',
  files: 'Fichiers',
  skillItems: 'Choses à savoir',
  links: 'Liens',
  pages: (count: number) => (count === 1 ? '1 page' : `${count} pages`),
  meta: {
    type: 'type',
    spaces: 'espaces',
    created: 'créée',
    updated: 'modifiée',
    deleted: 'supprimée',
    id: 'id',
  },
  /** Links leaving the entry, then links coming to it (the app's words, section « Liens »). */
  outgoing: {
    part_of: 'Fait partie de',
    prerequisite_of: 'Prérequis de',
    related_to: 'En rapport avec',
    evidence_for: 'Preuve de',
    mentions: 'Mentionne',
  } as Record<string, string>,
  incoming: {
    part_of: 'Contient',
    prerequisite_of: 'Demande d’abord',
    related_to: 'En rapport avec',
    evidence_for: 'Preuves',
    mentions: 'Mentionnée dans',
  } as Record<string, string>,
  readme: {
    title: 'Export DamdiPedia',
    exportedAt: (day: string) => `Exporté le ${day}.`,
    counts: (entries: number, files: number) =>
      `${entries} ${entries === 1 ? 'fiche' : 'fiches'}, ${files} ${files === 1 ? 'fichier joint' : 'fichiers joints'}.`,
    tree: [
      '- `fiches/` : une fiche par fichier Markdown, dans le dossier de son premier espace. Ses champs sont dans l’en-tête, entre les deux lignes `---`. Ses fichiers joints sont dans un dossier du même nom.',
      '- `journal/` : les séances, datées, et un fichier par année avec la note et le mot de tes journées.',
      '- `corbeille/` : les fiches de la corbeille.',
      '- `à ranger/` : les photos et fichiers des récits pas encore rangés.',
      '- `data.json` : toutes les données, table par table, y compris l’historique des versions et les captures. C’est lui qui servirait à tout restaurer.',
    ],
    reading:
      'Ces fichiers se lisent sans l’app : avec Obsidian (ouvrir le dossier comme coffre), VS Code ou n’importe quel éditeur de texte.',
    missing: 'Fichiers introuvables dans le stockage au moment de l’export :',
  },
} as const;

/** A file of the export, read from the storage of the app. */
export interface ExportedFile {
  /** Path in the export. */
  path: string;
  fileId: string;
  bucket: string;
  storagePath: string;
  size: number | null;
}

export interface ExportPlan {
  /** Markdown files and `data.json`. */
  texts: { path: string; text: string }[];
  /** Files to copy from the storage. */
  files: ExportedFile[];
  entryCount: number;
}

// Names -------------------------------------------------------------------------------------------

const FORBIDDEN = /[<>:"/\\|?*[\]\u0000-\u001f\u007f]/g; // eslint-disable-line no-control-regex
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
const NAME_MAX = 80;

/** A file or folder name that every system accepts, from a title or a name. */
export function safeName(name: string, fallback: string, max = NAME_MAX): string {
  let safe = name.normalize('NFC').replace(FORBIDDEN, ' ').replace(/\s+/g, ' ').trim();
  safe = Array.from(safe).slice(0, max).join('').trim();
  safe = safe.replace(/[. ]+$/, '');
  if (safe === '') safe = fallback;
  if (RESERVED.test(safe) || safe.startsWith('.')) safe = `_${safe}`;
  return safe;
}

/** A name of a file, its extension kept even when the rest is cut. */
function safeFileName(name: string, fallback: string): string {
  const match = /^(.*?)(\.[A-Za-z0-9]{1,10})?$/.exec(name.trim());
  const extension = match?.[2]?.toLowerCase() ?? '';
  return safeName(match?.[1] ?? '', fallback) + extension;
}

/** Hands out names that differ, letter case aside, from the names already taken. */
class NameBook {
  private readonly taken = new Set<string>();

  has(path: string): boolean {
    return this.taken.has(path.toLowerCase());
  }

  take(path: string): void {
    this.taken.add(path.toLowerCase());
  }

  /** `base`, or `base (2)`, `base (3)`… so that each of `forms(base)` is still free. */
  free(base: string, forms: (name: string) => string[]): string {
    for (let index = 1; ; index += 1) {
      const name = index === 1 ? base : `${base} (${index})`;
      if (forms(name).every((path) => !this.has(path))) return name;
    }
  }
}

/** A link from the file `from` to the file `to`, both paths in the export. */
export function relativeLink(from: string, to: string): string {
  const source = from.split('/').slice(0, -1);
  const target = to.split('/');
  let common = 0;
  while (common < source.length && common < target.length - 1 && source[common] === target[common])
    common += 1;
  const parts = [...source.slice(common).map(() => '..'), ...target.slice(common)];
  return parts.map((part) => encodeURIComponent(part).replace(/[!'()*]/g, percent)).join('/');
}

// Markdown ----------------------------------------------------------------------------------------

interface Mark {
  type: string;
  attrs?: Record<string, unknown>;
}
type Node = DocNode & { marks?: Mark[] };

const MARK_ORDER = ['link', 'bold', 'italic', 'strike', 'underline', 'code'];

/** `%28` for `(`: characters a Markdown link target cannot hold as they are. */
function percent(char: string): string {
  return `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`;
}

/** Text written as it is in Markdown: its marks and brackets escaped. */
export function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_[\]<>|~]/g, '\\$&');
}

/** A line that Markdown would read as a heading, a list or a quote, written as plain text. */
function escapeLineStart(line: string): string {
  return line.replace(/^(\s*)(#{1,6}(?=\s|$)|[-+>](?=\s)|=+(?=\s*$)|(\d+)([.)])(?=\s))/, (...m) => {
    const [, space, marker, digits, dot] = m as (string | undefined)[];
    if (digits !== undefined && dot !== undefined) return `${space ?? ''}${digits}\\${dot}`;
    return `${space ?? ''}\\${marker ?? ''}`;
  });
}

function marksOf(node: Node): Mark[] {
  return (node.marks ?? [])
    .filter((mark) => MARK_ORDER.includes(mark.type))
    .sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type));
}

function sameMark(a: Mark, b: Mark): boolean {
  return a.type === b.type && (a.type !== 'link' || a.attrs?.href === b.attrs?.href);
}

function openMark(mark: Mark): string {
  switch (mark.type) {
    case 'link':
      return '[';
    case 'bold':
      return '**';
    case 'italic':
      return '*';
    case 'strike':
      return '~~';
    case 'underline':
      return '<u>';
    default:
      return '`';
  }
}

function closeMark(mark: Mark): string {
  switch (mark.type) {
    case 'link': {
      const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : '';
      return `](${href.replace(/[ ()<>]/g, percent)})`;
    }
    case 'underline':
      return '</u>';
    default:
      return openMark(mark);
  }
}

export type MentionTarget = (entryId: string) => { href: string; title: string } | null;

interface MarkdownContext {
  /** The entry a mention points to: its current title and a relative link; null when absent. */
  linkOf: MentionTarget;
  /** In a table cell, line breaks become `<br>`. */
  inTable?: boolean;
  /** Levels added to every heading (at most 6), for a document set under a heading. */
  headingShift?: number;
}

/** Inline content: text with its marks, line breaks and mentions. */
function inlineMarkdown(nodes: readonly Node[], context: MarkdownContext): string {
  let out = '';
  const open: Mark[] = [];
  const closeFrom = (index: number) => {
    const trailing = /\s+$/.exec(out)?.[0] ?? '';
    out = out.slice(0, out.length - trailing.length);
    while (open.length > index) out += closeMark(open.pop() as Mark);
    out += trailing;
  };

  for (const node of nodes) {
    const marks = node.type === 'text' ? marksOf(node) : [];
    let keep = 0;
    while (keep < open.length && keep < marks.length && sameMark(open[keep]!, marks[keep]!))
      keep += 1;
    closeFrom(keep);

    let text: string;
    if (node.type === 'text') {
      const raw = typeof node.text === 'string' ? node.text : '';
      const inCode = marks.some((mark) => mark.type === 'code');
      text = inCode ? raw.replace(/`/g, 'ˋ') : escapeMarkdown(raw);
    } else if (node.type === 'hardBreak') {
      text = context.inTable ? '<br>' : '\\\n';
    } else if (node.type === 'mention') {
      const id = typeof node.attrs?.id === 'string' ? node.attrs.id : '';
      const label = typeof node.attrs?.label === 'string' ? node.attrs.label : '';
      const target = id ? context.linkOf(id.toLowerCase()) : null;
      text = target
        ? `[${escapeMarkdown(target.title || label)}](${target.href})`
        : `@${escapeMarkdown(label)}`;
    } else {
      text = inlineMarkdown(children(node), context);
    }

    if (keep < marks.length) {
      const leading = /^\s+/.exec(text)?.[0] ?? '';
      out += leading;
      text = text.slice(leading.length);
      for (const mark of marks.slice(keep)) {
        out += openMark(mark);
        open.push(mark);
      }
    }
    out += text;
  }
  closeFrom(0);
  return out;
}

function indent(text: string, first: string, rest: string): string {
  return text
    .split('\n')
    .map((line, index) => (index === 0 ? first + line : line === '' ? '' : rest + line))
    .join('\n');
}

function children(node: Node): Node[] {
  return Array.isArray(node.content) ? node.content : [];
}

function listItems(node: Node, context: MarkdownContext, marker: (index: number) => string) {
  return children(node)
    .map((item, index) => {
      const head = marker(index);
      const body = blocksMarkdown(children(item), context, true) || '';
      return indent(body, head, ' '.repeat(Math.min(head.length, 4)));
    })
    .join('\n');
}

function tableMarkdown(node: Node, context: MarkdownContext): string {
  const rows = children(node).map((row) =>
    children(row).map((cell) =>
      children(cell)
        .map((block) => inlineMarkdown(children(block), { ...context, inTable: true }))
        .filter((text) => text !== '')
        .join('<br>'),
    ),
  );
  const width = Math.max(1, ...rows.map((row) => row.length));
  const line = (cells: string[]) =>
    `| ${Array.from({ length: width }, (_, i) => cells[i] ?? '').join(' | ')} |`;
  const [head = [], ...body] = rows;
  return [line(head), line(Array.from({ length: width }, () => '---')), ...body.map(line)].join(
    '\n',
  );
}

function blockMarkdown(node: Node, context: MarkdownContext): string {
  switch (node.type) {
    case 'paragraph':
      return inlineMarkdown(children(node), context).split('\n').map(escapeLineStart).join('\n');
    case 'heading': {
      const level = Math.min(
        6,
        Math.max(1, Number(node.attrs?.level) || 2) + (context.headingShift ?? 0),
      );
      const text = inlineMarkdown(children(node), context);
      return text === '' ? '' : `${'#'.repeat(level)} ${text}`;
    }
    case 'bulletList':
      return listItems(node, context, () => '- ');
    case 'orderedList': {
      const start = Number(node.attrs?.start) || 1;
      return listItems(node, context, (index) => `${start + index}. `);
    }
    case 'taskList':
      return listItems(node, context, (index) =>
        children(node)[index]?.attrs?.checked === true ? '- [x] ' : '- [ ] ',
      );
    case 'blockquote':
      return indent(blocksMarkdown(children(node), context), '> ', '> ').replace(/^$/gm, '>');
    case 'callout':
      return indent(`[!NOTE]\n${blocksMarkdown(children(node), context)}`, '> ', '> ').replace(
        /^$/gm,
        '>',
      );
    case 'codeBlock': {
      const code = children(node)
        .map((child) => (typeof child.text === 'string' ? child.text : ''))
        .join('');
      const language = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
      const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
      const fence = '`'.repeat(Math.max(3, longest + 1));
      return `${fence}${language}\n${code}\n${fence}`;
    }
    case 'tablature': {
      const tab = children(node)
        .map((child) => (typeof child.text === 'string' ? child.text : ''))
        .join('');
      const longest = Math.max(0, ...(tab.match(/`+/g) ?? []).map((run) => run.length));
      const fence = '`'.repeat(Math.max(3, longest + 1));
      return tab.trim() === '' ? '' : `${fence}\n${tab}\n${fence}`;
    }
    case 'songGrid':
      return readSongSections(node.attrs?.sections)
        .map((section) => {
          const repeat = section.repeat > 1 ? ` ×${section.repeat}` : '';
          const chords = section.chords.trim();
          const head = `**${escapeLineStart(section.name.trim() || 'Section')}**${repeat}${chords ? ` : \`${chords}\`` : ''}`;
          const lyrics = section.lyrics
            .trim()
            .split('\n')
            .map((line) => escapeLineStart(line.trim()))
            .filter((line) => line !== '')
            .join('  \n');
          return lyrics ? `${head}\n\n${lyrics}` : head;
        })
        .join('\n\n');
    case BLOCK_NODE: {
      const block = readBlock(node.attrs);
      return block ? blockToMarkdown(block) : '';
    }
    case 'horizontalRule':
      return '---';
    case 'table':
      return tableMarkdown(node, context);
    case 'text':
    case 'mention':
    case 'hardBreak':
      return inlineMarkdown([node], context);
    default:
      return blocksMarkdown(children(node), context);
  }
}

function blocksMarkdown(nodes: readonly Node[], context: MarkdownContext, tight = false): string {
  const parts = nodes.map((node) => ({ node, text: blockMarkdown(node, context) }));
  let out = '';
  parts.forEach(({ node, text }) => {
    if (text === '') return;
    if (out !== '') out += tight && /List$/.test(node.type ?? '') ? '\n' : '\n\n';
    out += text;
  });
  return out;
}

/**
 * Markdown of a stored document (Tiptap JSON): headings, lists, task lists, quotes, callouts (as
 * `> [!NOTE]`), code, tables, links, bold, italic and @ mentions as links to the entries.
 */
export function docToMarkdown(
  doc: unknown,
  linkOf: MentionTarget = () => null,
  options: { headingShift?: number } = {},
): string {
  if (typeof doc !== 'object' || doc === null) return '';
  return blocksMarkdown(children(doc), { linkOf, headingShift: options.headingShift })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// YAML header -------------------------------------------------------------------------------------

type YamlValue = string | number | boolean | string[];

function yamlKey(key: string): string {
  return /^\p{L}[\p{L}\p{N} _-]*$/u.test(key) &&
    !/\s$/.test(key) &&
    !/^(true|false|null|yes|no|on|off|y|n)$/i.test(key)
    ? key
    : JSON.stringify(key);
}

function yamlHeader(entries: [string, YamlValue][]): string {
  const lines = ['---'];
  for (const [key, value] of entries) {
    if (Array.isArray(value)) {
      lines.push(`${yamlKey(key)}:`);
      for (const item of value) lines.push(`  - ${JSON.stringify(item)}`);
    } else {
      lines.push(
        `${yamlKey(key)}: ${typeof value === 'string' ? JSON.stringify(value) : String(value)}`,
      );
    }
  }
  lines.push('---');
  return lines.join('\n');
}

function optionLabel(def: FieldDef, value: string): string {
  return def.options?.find((option) => option.value === value)?.label ?? value;
}

/** A field's value in the header: what the app shows, a link for an entry. */
function yamlValue(
  def: FieldDef,
  raw: unknown,
  nameOf: (entryId: string) => string | null,
): YamlValue | undefined {
  const value = readFieldValue(def, raw);
  if (value === undefined) return undefined;
  switch (def.kind) {
    case 'duration':
      return typeof value === 'number' ? formatDuration(value) : undefined;
    case 'select':
    case 'status':
      return typeof value === 'string' ? optionLabel(def, value) : undefined;
    case 'multi_select':
      return Array.isArray(value) ? value.map((item) => optionLabel(def, item)) : undefined;
    case 'entry_ref': {
      const name = typeof value === 'string' ? nameOf(value.toLowerCase()) : null;
      return name ? `[[${name}]]` : undefined;
    }
    default:
      return value;
  }
}

// The tree ----------------------------------------------------------------------------------------

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function day(value: unknown): string {
  return text(value).slice(0, 10);
}

/** The day of a session: its date field, or the day it was created. */
function sessionDay(row: ExportRow): string {
  const fields = (row.fields ?? {}) as Record<string, unknown>;
  return /^\d{4}-\d{2}-\d{2}/.test(text(fields.date)) ? day(fields.date) : day(row.created_at);
}

const KIND_NAMES: Record<string, string> = {
  pdf: 'PDF',
  txt: 'texte',
  image: 'image',
  pptx: 'PPTX',
  audio: 'audio',
  other: 'fichier',
};

interface PlannedEntry {
  row: ExportRow;
  id: string;
  /** Path of its Markdown file. */
  path: string;
  /** Its name, without `.md`: the folder of its files, and the target of `[[…]]`. */
  name: string;
}

/**
 * The tree of an export: where each entry and each file goes, and the text of each Markdown file
 * and of `data.json`. The files are read afterwards (`files`); `exportReadme` says which were
 * missing.
 */
export function planExport(tables: ExportTables, exportedAt: string): ExportPlan {
  const book = new NameBook();
  for (const reserved of ['data.json', 'lisezmoi.md']) book.take(reserved);

  const spaces = [...tables.spaces].sort(
    (a, b) => Number(a.position ?? 0) - Number(b.position ?? 0),
  );
  const spaceFolder = new Map<string, string>();
  for (const space of spaces) {
    const base = safeName(text(space.name), EXPORT_TEXT.noSpace);
    const name = book.free(`${EXPORT_TEXT.entries}/${base}`, (path) => [path]);
    book.take(name);
    spaceFolder.set(text(space.id), name);
  }
  const noSpace = book.free(`${EXPORT_TEXT.entries}/${EXPORT_TEXT.noSpace}`, (path) => [path]);
  book.take(noSpace);
  const spaceOrder = new Map(spaces.map((space, index) => [text(space.id), index]));
  const spaceNames = new Map(spaces.map((space) => [text(space.id), text(space.name)]));

  const types = new Map(tables.entry_types.map((type) => [text(type.id), type]));
  const spacesOf = new Map<string, string[]>();
  for (const link of tables.entry_spaces) {
    const list = spacesOf.get(text(link.entry_id)) ?? [];
    list.push(text(link.space_id));
    spacesOf.set(text(link.entry_id), list);
  }
  for (const list of spacesOf.values())
    list.sort((a, b) => (spaceOrder.get(a) ?? 0) - (spaceOrder.get(b) ?? 0));

  // Places, entries sorted by creation so that a name keeps its number from one export to the next.
  const planned = new Map<string, PlannedEntry>();
  const entries = [...tables.entries].sort(
    (a, b) =>
      text(a.created_at).localeCompare(text(b.created_at)) || text(a.id).localeCompare(text(b.id)),
  );
  for (const row of entries) {
    const id = text(row.id).toLowerCase();
    const type = types.get(text(row.type_id));
    const title = text(row.title).trim();
    let folder: string;
    let base: string;
    if (row.deleted_at) {
      folder = EXPORT_TEXT.trash;
      base = safeName(title, EXPORT_TEXT.untitled);
    } else if (type?.system_kind === 'session') {
      folder = EXPORT_TEXT.journal;
      base = safeName(`${sessionDay(row)} ${title || EXPORT_TEXT.session}`, EXPORT_TEXT.session);
    } else {
      const first = spacesOf.get(text(row.id))?.[0];
      folder = (first && spaceFolder.get(first)) || noSpace;
      base = safeName(title, EXPORT_TEXT.untitled);
    }
    const name = book.free(base, (candidate) => [
      `${folder}/${candidate}.md`,
      `${folder}/${candidate}`,
    ]);
    book.take(`${folder}/${name}.md`);
    book.take(`${folder}/${name}`);
    planned.set(id, { row, id, path: `${folder}/${name}.md`, name });
  }

  // Files, in the folder of their entry; those of a capture not filed yet, in « à ranger ».
  const files: ExportedFile[] = [];
  const filesOf = new Map<string, { file: ExportedFile; row: ExportRow }[]>();
  const sortedFiles = [...tables.files].sort((a, b) =>
    text(a.created_at).localeCompare(text(b.created_at)),
  );
  for (const row of sortedFiles) {
    if (row.extract_status === 'uploading') continue;
    const entry = planned.get(text(row.entry_id).toLowerCase());
    if (!entry && text(row.capture_id) === '') continue;
    const folder = entry ? entry.path.replace(/\.md$/, '') : EXPORT_TEXT.pending;
    const fileName = safeFileName(text(row.name), EXPORT_TEXT.file);
    const dot = fileName.lastIndexOf('.');
    const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
    const extension = dot > 0 ? fileName.slice(dot) : '';
    const name = book.free(stem, (candidate) => [`${folder}/${candidate}${extension}`]);
    const path = `${folder}/${name}${extension}`;
    book.take(path);
    const file: ExportedFile = {
      path,
      fileId: text(row.id),
      bucket: text(row.bucket) || 'files',
      storagePath: text(row.path),
      size: typeof row.size_bytes === 'number' ? row.size_bytes : null,
    };
    files.push(file);
    if (!entry) continue;
    const list = filesOf.get(entry.id) ?? [];
    list.push({ file, row });
    filesOf.set(entry.id, list);
  }

  const relationsFrom = new Map<string, ExportRow[]>();
  const relationsTo = new Map<string, ExportRow[]>();
  for (const relation of tables.relations) {
    const from = text(relation.from_id).toLowerCase();
    const to = text(relation.to_id).toLowerCase();
    relationsFrom.set(from, [...(relationsFrom.get(from) ?? []), relation]);
    relationsTo.set(to, [...(relationsTo.get(to) ?? []), relation]);
  }

  const itemsOf = new Map<string, ExportRow[]>();
  for (const item of tables.skill_items) {
    const skill = text(item.skill_id).toLowerCase();
    itemsOf.set(skill, [...(itemsOf.get(skill) ?? []), item]);
  }

  const texts: ExportPlan['texts'] = [];
  for (const entry of planned.values()) {
    texts.push({
      path: entry.path,
      text: entryMarkdown(entry, {
        planned,
        type: types.get(text(entry.row.type_id)),
        spaceNames: (spacesOf.get(text(entry.row.id)) ?? [])
          .map((id) => spaceNames.get(id) ?? '')
          .filter((name) => name !== ''),
        files: filesOf.get(entry.id) ?? [],
        items: itemsOf.get(entry.id) ?? [],
        from: relationsFrom.get(entry.id) ?? [],
        to: relationsTo.get(entry.id) ?? [],
      }),
    });
  }

  const yearDays = new Map<string, ExportRow[]>();
  for (const row of tables.day_notes) {
    if (typeof row.rating !== 'number' && text(row.note).trim() === '') continue;
    const year = day(row.day).slice(0, 4);
    yearDays.set(year, [...(yearDays.get(year) ?? []), row]);
  }
  for (const [year, rows] of [...yearDays].sort(([a], [b]) => a.localeCompare(b))) {
    const title = EXPORT_TEXT.days(year);
    const name = book.free(title, (candidate) => [`${EXPORT_TEXT.journal}/${candidate}.md`]);
    const path = `${EXPORT_TEXT.journal}/${name}.md`;
    book.take(path);
    const parts = rows
      .sort((a, b) => day(a.day).localeCompare(day(b.day)))
      .flatMap((row) => [
        `## ${EXPORT_TEXT.dayHeading(day(row.day), typeof row.rating === 'number' ? row.rating : null)}`,
        ...(text(row.note).trim() === '' ? [] : [docToMarkdown(textToDoc(text(row.note)))]),
      ]);
    texts.push({ path, text: `${[`# ${title}`, ...parts].join('\n\n')}\n` });
  }

  const data = {
    format: 'damdipedia-export',
    version: EXPORT_FORMAT_VERSION,
    exported_at: exportedAt,
    files: Object.fromEntries(files.map((file) => [file.fileId, file.path])),
    tables: Object.fromEntries(EXPORT_TABLES.map((table) => [table, tables[table].map(exportRow)])),
  };
  texts.push({ path: 'data.json', text: `${JSON.stringify(data, null, 1)}\n` });

  return { texts, files, entryCount: planned.size };
}

interface EntryContext {
  planned: Map<string, PlannedEntry>;
  type: ExportRow | undefined;
  spaceNames: string[];
  files: { file: ExportedFile; row: ExportRow }[];
  /** The things to know of a skill. */
  items: ExportRow[];
  from: ExportRow[];
  to: ExportRow[];
}

function entryMarkdown(entry: PlannedEntry, context: EntryContext): string {
  const { row } = entry;
  const linkOf = (id: string) => {
    const target = context.planned.get(id);
    return target
      ? {
          href: relativeLink(entry.path, target.path),
          title: text(target.row.title).trim() || EXPORT_TEXT.untitled,
        }
      : null;
  };
  const nameOf = (id: string) => context.planned.get(id)?.name ?? null;

  const header: [string, YamlValue][] = [];
  const used = new Set<string>();
  const add = (key: string, value: YamlValue) => {
    let name = key;
    for (let index = 2; used.has(name.toLowerCase()); index += 1) name = `${key} (${index})`;
    used.add(name.toLowerCase());
    header.push([name, value]);
  };
  const meta = EXPORT_TEXT.meta;
  if (context.type) add(meta.type, text(context.type.name));
  if (context.spaceNames.length > 0) add(meta.spaces, context.spaceNames);
  const fields = (row.fields ?? {}) as Record<string, unknown>;
  for (const def of parseFieldDefs(context.type?.fields)) {
    const value = yamlValue(def, fields[def.key], nameOf);
    if (value !== undefined) add(def.label, value);
  }
  add(meta.created, text(row.created_at));
  add(meta.updated, text(row.updated_at));
  if (row.deleted_at) add(meta.deleted, text(row.deleted_at));
  add(meta.id, text(row.id));

  const title =
    text(row.title).trim() ||
    (context.type?.system_kind === 'session'
      ? EXPORT_TEXT.sessionOf(sessionDay(row))
      : EXPORT_TEXT.untitled);
  const parts = [yamlHeader(header), `# ${escapeMarkdown(title)}`];
  const body = docToMarkdown(row.content, linkOf);
  if (body !== '') parts.push(body);

  const raw = text(row.raw_text).trim();
  if (raw !== '') parts.push(`## ${EXPORT_TEXT.rawText}`, docToMarkdown(textToDoc(raw)));

  if (context.items.length > 0) {
    const lines = [...context.items]
      .sort(
        (a, b) =>
          Number(a.position ?? 0) - Number(b.position ?? 0) ||
          text(a.created_at).localeCompare(text(b.created_at)),
      )
      .map((item) => `- [${item.done === true ? 'x' : ' '}] ${escapeMarkdown(text(item.label))}`);
    parts.push(`## ${EXPORT_TEXT.skillItems}`, lines.join('\n'));
  }

  if (context.files.length > 0) {
    const lines = context.files.map(({ file, row: fileRow }) => {
      const details = [KIND_NAMES[text(fileRow.kind)] ?? KIND_NAMES.other];
      if (typeof fileRow.page_count === 'number' && fileRow.kind !== 'image')
        details.push(EXPORT_TEXT.pages(fileRow.page_count));
      const name = file.path.split('/').pop() ?? '';
      return `- [${escapeMarkdown(name)}](${relativeLink(entry.path, file.path)}) · ${details.join(' · ')}`;
    });
    parts.push(`## ${EXPORT_TEXT.files}`, lines.join('\n'));
  }

  const groups = new Map<string, string[]>();
  const addLink = (label: string | undefined, id: string) => {
    const target = context.planned.get(id);
    if (!label || !target) return;
    const title = text(target.row.title).trim() || EXPORT_TEXT.untitled;
    const link = `[${escapeMarkdown(title)}](${relativeLink(entry.path, target.path)})`;
    groups.set(label, [...(groups.get(label) ?? []), link]);
  };
  for (const relation of context.from)
    addLink(EXPORT_TEXT.outgoing[text(relation.kind)], text(relation.to_id).toLowerCase());
  for (const relation of context.to)
    addLink(EXPORT_TEXT.incoming[text(relation.kind)], text(relation.from_id).toLowerCase());
  if (groups.size > 0) {
    const lines = [...groups].map(([label, links]) => `- ${label} : ${links.join(', ')}`);
    parts.push(`## ${EXPORT_TEXT.links}`, lines.join('\n'));
  }

  return `${parts.join('\n\n')}\n`;
}

/** The `LISEZMOI.md` at the root: what is where, and the files that could not be read. */
export function exportReadme(plan: ExportPlan, exportedAt: string, missing: string[]): string {
  const readme = EXPORT_TEXT.readme;
  const parts = [
    `# ${readme.title}`,
    `${readme.exportedAt(day(exportedAt))} ${readme.counts(plan.entryCount, plan.files.length - missing.length)}`,
    readme.tree.join('\n'),
    readme.reading,
  ];
  if (missing.length > 0)
    parts.push(readme.missing, missing.map((path) => `- ${escapeMarkdown(path)}`).join('\n'));
  return `${parts.join('\n\n')}\n`;
}

export const EXPORT_README = 'LISEZMOI.md';

/** `damdipedia-2026-12-14`: the name of the ZIP and of its folder. */
export function exportName(exportedAt: string): string {
  return `damdipedia-${day(exportedAt)}`;
}

// Import ------------------------------------------------------------------------------------------

/**
 * « Importer une sauvegarde »: 'add' brings back only what the account no longer has, 'replace'
 * puts the account back as it was in the backup.
 */
export const IMPORT_MODES = ['add', 'replace'] as const;
export type ImportMode = (typeof IMPORT_MODES)[number];

/** What `data.json` holds, read back. */
export interface ExportData {
  exportedAt: string;
  /** Path of each file in the export, by file id. */
  files: Record<string, string>;
  tables: ExportTables;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The content of a `data.json` written by the app or the backup, or null when it is not one, or
 * one of a later format than this app reads. A table missing from an older export is empty.
 */
export function readExportData(value: unknown): ExportData | null {
  if (!isRecord(value) || value.format !== 'damdipedia-export') return null;
  if (typeof value.version !== 'number' || value.version > EXPORT_FORMAT_VERSION) return null;
  if (!isRecord(value.tables)) return null;
  const tables = emptyExportTables();
  for (const table of EXPORT_TABLES) {
    const rows = value.tables[table];
    if (rows === undefined) continue;
    if (!Array.isArray(rows) || !rows.every(isRecord)) return null;
    tables[table] = rows;
  }
  const files: Record<string, string> = {};
  if (isRecord(value.files)) {
    for (const [id, path] of Object.entries(value.files)) {
      if (typeof path === 'string') files[id] = path;
    }
  }
  return {
    exportedAt: typeof value.exported_at === 'string' ? value.exported_at : '',
    files,
    tables,
  };
}

/** What a backup holds, as the import shows it before asking. */
export interface ExportSummary {
  spaces: number;
  /** Entries of the user's own types, trash included. */
  entries: number;
  sessions: number;
  files: number;
}

export function exportSummary(tables: ExportTables): ExportSummary {
  const sessionTypes = new Set(
    tables.entry_types.filter((row) => row.system_kind === 'session').map((row) => text(row.id)),
  );
  const systemTypes = new Set(
    tables.entry_types
      .filter((row) => row.system_kind !== null && row.system_kind !== undefined)
      .map((row) => text(row.id)),
  );
  return {
    spaces: tables.spaces.length,
    entries: tables.entries.filter((row) => !systemTypes.has(text(row.type_id))).length,
    sessions: tables.entries.filter((row) => sessionTypes.has(text(row.type_id))).length,
    files: tables.files.length,
  };
}
