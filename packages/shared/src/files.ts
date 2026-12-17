/**
 * Files of an entry (spec 8.8): what can be added, and how their text is cut into pages. PDFs are
 * read page by page in the browser; a text file is cut at line breaks into pages of a size the
 * search handles well.
 */

/** Kinds of file the app adds now. The base also knows audio and other (later steps). */
export const ADDED_FILE_KINDS = ['pdf', 'pptx', 'txt', 'image'] as const;
export type AddedFileKind = (typeof ADDED_FILE_KINDS)[number];

/** The bucket's limit (50 MiB), which is also the free plan's limit per file. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** States of a file: sent, then its text extracted (or not, for a picture). */
export const EXTRACT_STATUSES = ['uploading', 'pending', 'done', 'failed', 'skipped'] as const;
export type ExtractStatus = (typeof EXTRACT_STATUSES)[number];

/** The type of a PowerPoint presentation (Office Open XML). */
export const PPTX_TYPE =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const BY_EXTENSION: Record<string, { kind: AddedFileKind; contentType: string }> = {
  pdf: { kind: 'pdf', contentType: 'application/pdf' },
  pptx: { kind: 'pptx', contentType: PPTX_TYPE },
  txt: { kind: 'txt', contentType: 'text/plain' },
  text: { kind: 'txt', contentType: 'text/plain' },
  md: { kind: 'txt', contentType: 'text/markdown' },
  markdown: { kind: 'txt', contentType: 'text/markdown' },
  png: { kind: 'image', contentType: 'image/png' },
  jpg: { kind: 'image', contentType: 'image/jpeg' },
  jpeg: { kind: 'image', contentType: 'image/jpeg' },
  webp: { kind: 'image', contentType: 'image/webp' },
  gif: { kind: 'image', contentType: 'image/gif' },
  avif: { kind: 'image', contentType: 'image/avif' },
};

/**
 * What a file is, from its name: browsers give no type, or a vague one, for Markdown and some
 * pictures. Null for a file the app does not take.
 */
export function addedFileType(name: string): { kind: AddedFileKind; contentType: string } | null {
  const extension = /\.([a-z0-9]+)$/i.exec(name.trim())?.[1]?.toLowerCase();
  return extension ? (BY_EXTENSION[extension] ?? null) : null;
}

/** The extensions accepted, for the file picker. */
export const ACCEPTED_FILE_EXTENSIONS = Object.keys(BY_EXTENSION).map(
  (extension) => `.${extension}`,
);

/** About the length of 6 pages of a book: long enough to read, short enough to rank well. */
export const TEXT_PAGE_CHARS = 20_000;

/**
 * Cuts a text into pages of at most `size` characters, at a line break when there is one. NUL
 * characters, which the base refuses, are left out.
 */
export function splitTextPages(text: string, size = TEXT_PAGE_CHARS): string[] {
  const clean = text.replace(/\0/g, '').replace(/\r\n?/g, '\n');
  if (clean.trim() === '') return [];
  const pages: string[] = [];
  let rest = clean;
  while (rest.length > size) {
    const cut = rest.lastIndexOf('\n', size);
    const at = cut > size / 2 ? cut + 1 : size;
    pages.push(rest.slice(0, at));
    rest = rest.slice(at);
  }
  if (rest.trim() !== '') pages.push(rest);
  return pages;
}
