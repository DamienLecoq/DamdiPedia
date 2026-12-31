import { BLOCK_NODE, blockToText, readBlock, songGridText } from './blocks';

/** A node of a Tiptap (ProseMirror) JSON document, as stored in `entries.content`. */
export interface DocNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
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
      return songGridText(node.attrs);
    case BLOCK_NODE: {
      const block = readBlock(node.attrs);
      return block ? blockToText(block) : '';
    }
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

/**
 * A document from an answer of the Memory (step 7, an action that creates an entry): paragraphs,
 * lists (« - », « 1. »), bold (**…**); a citation of an entry becomes a mention of it, the other
 * citations (a page, a moment, a day) are left out.
 */
export function answerToDoc(
  text: string,
  entryOf: (ref: string) => { id: string; label: string } | null,
): DocNode {
  const inline = (line: string): DocNode[] => {
    const nodes: DocNode[] = [];
    const pushText = (value: string, bold: boolean) => {
      if (value === '') return;
      nodes.push({ type: 'text', text: value, ...(bold ? { marks: [{ type: 'bold' }] } : {}) });
    };
    for (const [index, part] of line.split('**').entries()) {
      const bold = index % 2 === 1;
      let rest = part;
      for (const match of part.matchAll(/\[\[([^\]]*)\]\]/g)) {
        const at = rest.indexOf(match[0]);
        pushText(rest.slice(0, at), bold);
        rest = rest.slice(at + match[0].length);
        const entry = entryOf((match[1] ?? '').trim());
        if (entry) nodes.push({ type: 'mention', attrs: { id: entry.id, label: entry.label } });
      }
      pushText(rest, bold);
    }
    // Spaces left around a citation taken out.
    const last = nodes.at(-1);
    if (last?.type === 'text' && typeof last.text === 'string') last.text = last.text.trimEnd();
    return nodes.filter((node) => node.type !== 'text' || node.text !== '');
  };
  const content: DocNode[] = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (line === '') continue;
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const kind = bullet ? 'bulletList' : 'orderedList';
      const item: DocNode = {
        type: 'listItem',
        content: [{ type: 'paragraph', content: inline((bullet ?? numbered)?.[1] ?? '') }],
      };
      const last = content.at(-1);
      if (last?.type === kind) last.content?.push(item);
      else content.push({ type: kind, content: [item] });
    } else if (heading) {
      content.push({ type: 'heading', attrs: { level: 3 }, content: inline(heading[1] ?? '') });
    } else {
      content.push({ type: 'paragraph', content: inline(line) });
    }
  }
  return { type: 'doc', content };
}
