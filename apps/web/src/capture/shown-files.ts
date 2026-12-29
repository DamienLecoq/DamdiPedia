import type { AddedFileKind } from '@damdipedia/shared';
import { useFileLinks } from '@/data/queries';
import type { CaptureFile } from '@/data/repo';

/** A file joined to what is told, as shown: a photo small, any other file by its name. */
export interface ShownFile {
  id: string;
  name: string;
  kind: AddedFileKind;
  /** Where its picture is read; none while it loads. */
  url?: string | undefined;
  /** Joined here and not sent yet: it can be taken out. */
  removable?: boolean;
}

/** The files of saved captures, with the links of their photos. */
export function useShownCaptureFiles(files: readonly CaptureFile[]): ShownFile[] {
  const links = useFileLinks(files.filter((file) => file.kind === 'image').map((file) => file.id));
  return files.map((file) => ({
    id: file.id,
    name: file.name,
    kind: file.kind,
    url: links.data?.[file.id],
  }));
}
