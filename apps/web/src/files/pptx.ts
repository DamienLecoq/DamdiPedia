/**
 * The text of a PowerPoint presentation (spec 8.8): a PPTX is a ZIP archive of XML. Each slide
 * gives one page: its text, then its speaker notes. The slides come in the order of the
 * presentation, not of their file names.
 */

const PRESENTATION = 'ppt/presentation.xml';
const MAIN_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

type Files = Record<string, Uint8Array>;

function xml(files: Files, path: string): Document | null {
  const bytes = files[path];
  if (!bytes) return null;
  const parsed = new DOMParser().parseFromString(
    new TextDecoder().decode(bytes),
    'application/xml',
  );
  return parsed.getElementsByTagName('parsererror').length > 0 ? null : parsed;
}

/** The folder of a part and the part a relationship points to, from that folder. */
function resolve(from: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = from.split('/').slice(0, -1);
  for (const piece of target.split('/')) {
    if (piece === '..') parts.pop();
    else if (piece !== '.') parts.push(piece);
  }
  return parts.join('/');
}

/** The relationships of a part: id → path, and the paths by type. */
function relationships(
  files: Files,
  part: string,
): Array<{ id: string; type: string; path: string }> {
  const folder = part.split('/').slice(0, -1).join('/');
  const name = part.split('/').pop() ?? '';
  const document = xml(files, `${folder}/_rels/${name}.rels`);
  if (!document) return [];
  return Array.from(document.getElementsByTagName('Relationship')).map((element) => ({
    id: element.getAttribute('Id') ?? '',
    type: element.getAttribute('Type') ?? '',
    path: resolve(part, element.getAttribute('Target') ?? ''),
  }));
}

/** The text of a slide or of its notes: one line per paragraph, the slide number left out. */
function partText(document: Document | null): string {
  if (!document) return '';
  const lines: string[] = [];
  for (const paragraph of Array.from(document.getElementsByTagNameNS(MAIN_NS, 'p'))) {
    let line = '';
    for (const node of Array.from(paragraph.getElementsByTagNameNS(MAIN_NS, '*'))) {
      if (node.localName === 't' && node.parentElement?.localName !== 'fld') {
        line += node.textContent ?? '';
      } else if (node.localName === 'br') {
        line += '\n';
      }
    }
    if (line.trim() !== '') lines.push(line.trim());
  }
  return lines.join('\n');
}

/** The slides, in order; those found only by their file name come after, by their number. */
function slidePaths(files: Files): string[] {
  const ordered: string[] = [];
  const presentation = xml(files, PRESENTATION);
  if (presentation) {
    const byId = new Map(relationships(files, PRESENTATION).map((rel) => [rel.id, rel.path]));
    for (const slide of Array.from(presentation.getElementsByTagName('p:sldId'))) {
      const path = byId.get(slide.getAttributeNS(REL_NS, 'id') ?? slide.getAttribute('r:id') ?? '');
      if (path && files[path]) ordered.push(path);
    }
  }
  const number = (path: string) => Number(/slide(\d+)\.xml$/.exec(path)?.[1] ?? 0);
  const others = Object.keys(files)
    .filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path) && !ordered.includes(path))
    .sort((a, b) => number(a) - number(b));
  return [...ordered, ...others];
}

/** One page per slide: its text, then « Notes : » and its notes when it has some. */
export async function extractPptxPages(blob: Blob): Promise<string[]> {
  const { unzipSync } = await import('fflate');
  const files: Files = unzipSync(new Uint8Array(await blob.arrayBuffer()), {
    filter: (file) => file.name.endsWith('.xml') || file.name.endsWith('.rels'),
  });
  const pages = slidePaths(files).map((slide) => {
    const text = partText(xml(files, slide));
    const notesPath = relationships(files, slide).find((rel) => rel.type.endsWith('/notesSlide'));
    const notes = notesPath ? partText(xml(files, notesPath.path)) : '';
    return notes ? `${text}\n\nNotes : ${notes}`.trim() : text;
  });
  return pages.some((page) => page !== '') ? pages : [];
}
