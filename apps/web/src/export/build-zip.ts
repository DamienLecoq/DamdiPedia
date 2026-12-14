import {
  EXPORT_README,
  exportName,
  exportReadme,
  planExport,
  type ExportedFile,
} from '@damdipedia/shared';
import type { Zippable } from 'fflate';
import { RepoError, type Repo } from '@/data/repo';

export interface ExportProgress {
  /** Files read so far, out of `total`. */
  done: number;
  total: number;
}

export interface ExportZip {
  blob: Blob;
  /** `damdipedia-2026-12-14.zip`. */
  name: string;
  /** Files the storage no longer had: listed in LISEZMOI.md. */
  missing: string[];
}

async function readStored(repo: Repo, file: ExportedFile): Promise<Blob | null> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await repo.readFile({ path: file.storagePath });
    } catch (error) {
      if (error instanceof RepoError && error.code === 'not_found') return null;
      if (attempt >= 2) throw error;
    }
  }
}

/**
 * « Tout exporter » (spec 13): every row of the account, its entries in Markdown and its files, in
 * one ZIP built in the browser. Files are read one after the other; a file the storage no longer
 * has is listed instead of stopping the export, any other failure stops it.
 */
export async function buildExportZip(
  repo: Repo,
  onProgress: (progress: ExportProgress) => void = () => {},
  now: Date = new Date(),
): Promise<ExportZip> {
  const exportedAt = now.toISOString();
  const [tables, { zipSync }] = await Promise.all([repo.exportTables(), import('fflate')]);
  const plan = planExport(tables, exportedAt);
  const folder = exportName(exportedAt);
  const encoder = new TextEncoder();
  const zipped: Zippable = {};
  for (const { path, text } of plan.texts)
    zipped[`${folder}/${path}`] = [encoder.encode(text), { level: 6 }];

  const missing: string[] = [];
  onProgress({ done: 0, total: plan.files.length });
  for (const [index, file] of plan.files.entries()) {
    const blob = await readStored(repo, file);
    if (blob) {
      // PDFs and pictures are already compressed: stored as they are.
      zipped[`${folder}/${file.path}`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
    } else {
      missing.push(file.path);
    }
    onProgress({ done: index + 1, total: plan.files.length });
  }
  zipped[`${folder}/${EXPORT_README}`] = [
    encoder.encode(exportReadme(plan, exportedAt, missing)),
    { level: 6 },
  ];

  const bytes = zipSync(zipped, { mtime: now });
  return {
    blob: new Blob([bytes], { type: 'application/zip' }),
    name: `${folder}.zip`,
    missing,
  };
}
