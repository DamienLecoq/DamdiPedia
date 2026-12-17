import { splitTextPages, type AddedFileKind } from '@damdipedia/shared';
import { extractPptxPages } from './pptx';

/**
 * Reads the text of a file, page by page, in the browser (spec 8.8): nothing is sent elsewhere.
 * pdf.js is loaded only here, the first time a PDF is read: the app's first load stays light.
 */
export async function extractPages(blob: Blob, kind: AddedFileKind): Promise<string[]> {
  if (kind === 'txt') return splitTextPages(await blob.text());
  if (kind === 'pdf') return extractPdfPages(blob);
  if (kind === 'pptx') return extractPptxPages(blob);
  return [];
}

async function extractPdfPages(blob: Blob): Promise<string[]> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const loading = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const document = await loading.promise;
  try {
    const pages: string[] = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        text += item.str;
        if (item.hasEOL) text += '\n';
      }
      pages.push(text.replace(/[ \t]+\n/g, '\n').trim());
      page.cleanup();
    }
    return pages;
  } finally {
    await loading.destroy();
  }
}
