import {
  addedFileType,
  CAPTURE_FILES_MAX,
  extensionOfType,
  MAX_FILE_BYTES,
  type NewCaptureFile,
} from '@damdipedia/shared';
import { isHeic } from '@/lib/heic';
import { keepFileContent } from '@/lib/kept-files';
import { shrinkPhoto } from '@/lib/photos';
import { captureFilesText } from '@/texts/capture';

/** Files made ready to join to what is told, and why the others are not. */
export interface PreparedFiles {
  added: NewCaptureFile[];
  problems: string[];
}

/** A file whose name has no extension (shared by another app): its type gives one. */
function named(file: File): File {
  if (addedFileType(file.name)) return file;
  const extension = extensionOfType(file.type);
  if (!extension) return file;
  const base = file.name.trim() === '' ? captureFilesText.unnamed : file.name.trim();
  return new File([file], `${base}.${extension}`, {
    type: file.type,
    lastModified: file.lastModified,
  });
}

/**
 * Makes files ready to join to what is told (step 12), from the "Joindre" button or a share from
 * another app: photos made lighter, contents kept on this device until they are sent, `room` of
 * them at most.
 */
export async function prepareFiles(
  owner: string,
  chosen: readonly File[],
  room: number,
): Promise<PreparedFiles> {
  const added: NewCaptureFile[] = [];
  const problems: string[] = [];
  for (const original of chosen) {
    if (added.length >= room) {
      problems.push(captureFilesText.tooMany(CAPTURE_FILES_MAX));
      break;
    }
    const file = named(original);
    const type = addedFileType(file.name);
    // A photo from a phone may come without a known extension: its type or its content says it.
    const picture = type
      ? type.kind === 'image'
      : file.type.startsWith('image/') || (await isHeic(file));
    const content = picture ? await shrinkPhoto(file) : file;
    const kept = addedFileType(content.name);
    if (!kept) {
      const name = original.name || captureFilesText.unnamed;
      problems.push(picture ? captureFilesText.unreadable(name) : captureFilesText.notTaken(name));
      continue;
    }
    if (content.size > MAX_FILE_BYTES) {
      problems.push(captureFilesText.tooBig(original.name));
      continue;
    }
    const id = crypto.randomUUID();
    await keepFileContent(owner, id, content);
    added.push({
      id,
      name: content.name,
      mime: kept.contentType,
      size_bytes: content.size,
      kind: kept.kind,
    });
  }
  return { added, problems };
}
