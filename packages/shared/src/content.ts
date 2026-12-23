import { readSongSections, sectionLine } from './music';

/** A node of a Tiptap (ProseMirror) JSON document, as stored in `entries.content`. */
export interface DocNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
}

/** Blocks whose children are inline: their text is joined without separators. */
const INLINE_PARENTS = new Set(['paragraph', 'heading', 'codeBlock', 'tablature']);

function isNode(value: unknown): value is DocNode {
  return typeof value === 'object' && value !== null;
}

function textOf(node: DocNode): string {
  switch (node.type) {
    case 'text':
      return typeof node.text === 'string' ? node.text : '';
    case 'hardBreak':
      return '\n';
    case 'mention':
      return typeof node.attrs?.label === 'string' ? node.attrs.label : '';
    case 'songGrid':
      return readSongSections(node.attrs?.sections)
        .flatMap((section) => [sectionLine(section), section.lyrics.trim()])
        .filter((line) => line !== '')
        .join('\n');
    default:
      break;
  }
  const children = (Array.isArray(node.content) ? node.content : []).filter(isNode);
  if (node.type && INLINE_PARENTS.has(node.type)) return children.map(textOf).join('');
  if (node.type === 'tableRow') return children.map((cell) => textOf(cell).trim()).join(' | ');
  return children
    .map(textOf)
    .filter((text) => text !== '')
    .join('\n');
}

/**
 * Plain text of a document, one block per line. It feeds full-text search (`content_text`, spec
 * 10.5) and, later, the context given to the AI.
 */
export function docToText(doc: unknown): string {
  if (!isNode(doc)) return '';
  return textOf(doc)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The entries a document mentions with @ (nodes `mention`, attrs.id), each once, in order. Like
 * private.mentioned_ids in the database, which links the entry to each of them.
 */
export function mentionedIds(doc: unknown): string[] {
  const ids = new Set<string>();
  const visit = (node: unknown): void => {
    if (!isNode(node)) return;
    const id = node.attrs?.id;
    if (node.type === 'mention' && typeof id === 'string' && UUID.test(id))
      ids.add(id.toLowerCase());
    if (Array.isArray(node.content)) node.content.forEach(visit);
  };
  visit(doc);
  return [...ids];
}

/**
 * A document from plain text: one paragraph per non-empty line, without the spaces around it.
 * The database files a capture the same way (`file_capture_as_session`).
 */
export function textToDoc(text: string): DocNode {
  const lines = text
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/^[ \t]+|[ \t]+$/g, ''))
    .filter((line) => line !== '');
  return {
    type: 'doc',
    content: lines.map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })),
  };
}
