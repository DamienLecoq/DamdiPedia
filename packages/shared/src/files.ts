import { z } from 'zod';

/**
 * Files of an entry (spec 8.8): what can be added, and how their text is cut into pages. PDFs are
 * read page by page in the browser; a text file is cut at line breaks into pages of a size the
 * search handles well.
 */

/** Kinds of file the app adds now. The base also knows audio and other (later steps). */
export const ADDED_FILE_KINDS = ['pdf', 'pptx', 'txt', 'image'] as const;
export type AddedFileKind = (typeof ADDED_FILE_KINDS)[number];

/**
 * At most 50 MiB per file: the limit of Supabase's free plan when the files were stored there, kept
 * with R2 so that a backup stays far below GitHub's 100 MB per file.
 */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

// Files joined to a capture (step 12) -------------------------------------------------------------

/** At most this many files per capture, photos included: the base refuses more. */
export const CAPTURE_FILES_MAX = 10;
/** The Librarian reads the first photos of a capture, at most this many (spec 8.5). */
export const CAPTURE_PHOTOS_READ = 5;

/** A file joined to a capture, as the app gives it before sending its content. */
export interface NewCaptureFile {
  id: string;
  name: string;
  mime: string;
  size_bytes: number;
  kind: AddedFileKind;
}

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

/**
 * The extension a file of this type takes, when its name has none: another app may share a file
 * named after its place in a phone (step 12), its type alone saying what it is.
 */
export function extensionOfType(contentType: string): string | null {
  const type = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  const found = Object.entries(BY_EXTENSION).find(([, known]) => known.contentType === type);
  return found ? found[0] : null;
}

/** The content types of the files the app stores, whatever their extension. */
export const STORED_FILE_TYPES: readonly string[] = [
  ...new Set(Object.values(BY_EXTENSION).map((type) => type.contentType)),
];

/** A stored type, without its parameters (« text/plain;charset=UTF-8 »), or null. */
export function storedFileType(contentType: string | null | undefined): string | null {
  const type = contentType?.split(';')[0]?.trim().toLowerCase() ?? '';
  return STORED_FILE_TYPES.includes(type) ? type : null;
}

// The stored files, in R2 behind the `api` Worker (lot added on 2026-12-29) ---------------------

/** Links asked at once: the covers of a gallery. */
export const FILE_URLS_MAX = 200;

export const fileUrlsRequestSchema = z.object({
  files: z
    .array(
      z.object({
        id: z.uuid(),
        /** The name to download the file under; without it, the file opens in the browser. */
        download: z.string().trim().min(1).max(255).optional(),
      }),
    )
    .min(1)
    .max(FILE_URLS_MAX),
});
export type FileUrlsRequest = z.infer<typeof fileUrlsRequestSchema>;

/** A link for each file, by file id. */
export const fileUrlsResponseSchema = z.object({ urls: z.record(z.string(), z.string()) });

export const fileUploadResponseSchema = z.object({ stored: z.literal(true) });

/** Stored contents deleted because their file went. */
export const fileCleanupResponseSchema = z.object({ removed: z.number().int().min(0) });

/** Files moved from the storage of Supabase to R2; `left` when more wait. */
export const fileMoveResponseSchema = z.object({
  moved: z.number().int().min(0),
  left: z.boolean(),
});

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
