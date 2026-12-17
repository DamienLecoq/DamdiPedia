import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { extractPptxPages } from '../src/files/pptx';

const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const SLIDE = `${R}/slide`;
const NOTES = `${R}/notesSlide`;

/** A slide or notes part: one paragraph per item, an array for runs and breaks. */
function part(root: 'sld' | 'notes', paragraphs: string[]): string {
  const body = paragraphs.map((text) => `<a:p>${text}</a:p>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><p:${root} xmlns:p="${P}" xmlns:a="${A}" xmlns:r="${R}"><p:cSld><p:spTree><p:sp><p:txBody>${body}</p:txBody></p:sp></p:spTree></p:cSld></p:${root}>`;
}

function run(text: string): string {
  return `<a:r><a:t>${text}</a:t></a:r>`;
}

function rels(list: Array<[id: string, type: string, target: string]>): string {
  const items = list
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${RELS}">${items}</Relationships>`;
}

/** Two slides whose files are numbered against the order of the presentation. */
function presentation(): Blob {
  const files = {
    'ppt/presentation.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><p:presentation xmlns:p="${P}" xmlns:r="${R}"><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/></p:sldIdLst></p:presentation>`,
    ),
    'ppt/_rels/presentation.xml.rels': strToU8(
      rels([
        ['rId1', SLIDE, 'slides/slide1.xml'],
        ['rId2', SLIDE, 'slides/slide2.xml'],
      ]),
    ),
    'ppt/slides/slide2.xml': strToU8(
      part('sld', [
        run('Les hiragana'),
        `${run('あ')}<a:br/>${run('い')}`,
        `<a:fld type="slidenum"><a:t>1</a:t></a:fld>`,
      ]),
    ),
    'ppt/slides/_rels/slide2.xml.rels': strToU8(
      rels([['rId1', NOTES, '../notesSlides/notesSlide1.xml']]),
    ),
    'ppt/notesSlides/notesSlide1.xml': strToU8(part('notes', [run('Bien prononcer le う')])),
    'ppt/slides/slide1.xml': strToU8(part('sld', [run('Les katakana')])),
    'ppt/media/image1.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
  };
  return new Blob([zipSync(files)]);
}

describe('the text of a PowerPoint (spec 8.8)', () => {
  it('gives a page per slide, in the order of the presentation, with its notes', async () => {
    expect(await extractPptxPages(presentation())).toEqual([
      'Les hiragana\nあ\nい\n\nNotes : Bien prononcer le う',
      'Les katakana',
    ]);
  });

  it('gives no page when no slide has text', async () => {
    const empty = new Blob([
      zipSync({ 'ppt/slides/slide1.xml': strToU8(part('sld', ['<a:r><a:t> </a:t></a:r>'])) }),
    ]);
    expect(await extractPptxPages(empty)).toEqual([]);
  });
});
