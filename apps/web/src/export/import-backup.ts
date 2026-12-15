import { readExportData, type ExportData, type ImportMode } from '@damdipedia/shared';
import { RepoError, type ImportCounts, type Repo } from '@/data/repo';

/** A backup chosen for the import: `data.json` read, and its files at hand. */
export interface BackupArchive {
  /** The name of the ZIP or of the folder, as the screen shows it. */
  name: string;
  data: ExportData;
  /** A file of the export, by its path in the export; null when the backup does not have it. */
  read(path: string): Promise<Blob | null>;
}

/** The ZIP or the folder holds no `data.json` the app can read. */
export class NotABackupError extends Error {
  constructor() {
    super('No readable data.json');
    this.name = 'NotABackupError';
  }
}

/**
 * The folder holding `data.json` closest to the top: the ZIP of the app puts everything in
 * `damdipedia-<day>/`, the backup in `export/<account>/`.
 */
function rootOf(paths: string[]): string | null {
  const found = paths
    .filter((path) => path === 'data.json' || path.endsWith('/data.json'))
    .sort((one, two) => one.split('/').length - two.split('/').length)[0];
  return found === undefined ? null : found.slice(0, -'data.json'.length);
}

function parse(text: string): ExportData {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new NotABackupError();
  }
  const data = readExportData(json);
  if (!data) throw new NotABackupError();
  return data;
}

/** A ZIP made by « Tout exporter ». It is read whole, in the browser. */
export async function readZipBackup(file: File): Promise<BackupArchive> {
  const { unzip } = await import('fflate');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(bytes, (error, result) => {
      if (error) reject(new NotABackupError());
      else resolve(result);
    });
  });
  const root = rootOf(Object.keys(files));
  const json = root === null ? undefined : files[`${root}data.json`];
  if (root === null || !json) throw new NotABackupError();
  return {
    name: file.name,
    data: parse(new TextDecoder().decode(json)),
    read: (path) => {
      const content = files[`${root}${path}`];
      return Promise.resolve(content ? new Blob([content.slice()]) : null);
    },
  };
}

/** A folder chosen with the folder picker: `export/<account>/` of the backup, or an unzipped export. */
export async function readFolderBackup(files: File[]): Promise<BackupArchive> {
  const byPath = new Map(files.map((file) => [file.webkitRelativePath || file.name, file]));
  const root = rootOf([...byPath.keys()]);
  const json = root === null ? undefined : byPath.get(`${root}data.json`);
  if (root === null || !json) throw new NotABackupError();
  const top = (files[0]?.webkitRelativePath ?? '').split('/')[0] ?? '';
  return {
    name: top || json.name,
    data: parse(await json.text()),
    read: (path) => Promise.resolve(byPath.get(`${root}${path}`) ?? null),
  };
}

export interface ImportProgress {
  step: 'rows' | 'files';
  /** Files put back so far, out of `total`. */
  done: number;
  total: number;
}

export interface ImportResult {
  counts: ImportCounts;
  /** Files whose content went back into the storage. */
  stored: number;
  /** Names of the files the backup does not have: their entries keep them, without content. */
  missing: string[];
}

/**
 * Imports a backup (docs/plan.md, « Importer une sauvegarde »): its rows first, in one go, then the
 * content of its files, one after the other. A file the storage still has is left as it is. In
 * 'replace', the screen exports the current state before calling this.
 */
export async function importBackup(
  repo: Repo,
  archive: BackupArchive,
  mode: ImportMode,
  onProgress: (progress: ImportProgress) => void = () => {},
): Promise<ImportResult> {
  const { data } = archive;
  onProgress({ step: 'rows', done: 0, total: 0 });
  const counts = await repo.importBackup(mode, data.tables);

  const files = data.tables.files.filter((row) => row.extract_status !== 'uploading');
  const missing: string[] = [];
  let stored = 0;
  onProgress({ step: 'files', done: 0, total: files.length });
  for (const [index, row] of files.entries()) {
    const id = String(row.id);
    const name = typeof row.name === 'string' ? row.name : id;
    const exportPath = data.files[id];
    const content = exportPath ? await archive.read(exportPath) : null;
    if (!content) {
      missing.push(name);
    } else {
      const contentType = typeof row.mime === 'string' ? row.mime : null;
      try {
        if ((await repo.restoreFile(String(row.path), content, contentType)) === 'stored') {
          stored += 1;
        }
      } catch (error) {
        // One file refused does not undo the rest: it is named at the end.
        if (error instanceof RepoError && error.code !== 'network') missing.push(name);
        else throw error;
      }
    }
    onProgress({ step: 'files', done: index + 1, total: files.length });
  }
  return { counts, stored, missing };
}
