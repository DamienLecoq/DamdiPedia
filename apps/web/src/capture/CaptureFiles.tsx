import type { Capture } from '@damdipedia/shared';
import { FileText, Image as ImageIcon, X } from 'lucide-react';
import { useCaptureFiles } from '@/data/queries';
import { captureFilesText } from '@/texts/capture';
import { useShownCaptureFiles, type ShownFile } from './shown-files';

/** The photos and files joined to a capture (step 12), in the order they were joined. */
export function FileStrip({
  files,
  onRemove,
  disabled = false,
}: {
  files: readonly ShownFile[];
  onRemove?: (id: string) => void;
  disabled?: boolean;
}) {
  if (files.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-3">
      {files.map((file) => (
        <li key={file.id} className="relative">
          {file.kind === 'image' ? (
            file.url ? (
              <img
                src={file.url}
                alt={captureFilesText.photo(file.name)}
                className="size-20 rounded-xl border-2 border-border object-cover"
              />
            ) : (
              <span
                role="img"
                aria-label={captureFilesText.photo(file.name)}
                className="flex size-20 items-center justify-center rounded-xl border-2 border-border bg-secondary"
              >
                <ImageIcon aria-hidden="true" className="size-6 text-muted-foreground" />
              </span>
            )
          ) : (
            <span className="flex h-20 max-w-56 items-center gap-2 rounded-xl border-2 border-border px-3 text-sm">
              <FileText aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
              <span className="line-clamp-2 break-all">{file.name}</span>
            </span>
          )}
          {onRemove && file.removable && (
            <button
              type="button"
              disabled={disabled}
              aria-label={captureFilesText.remove(file.name)}
              onClick={() => onRemove(file.id)}
              className="absolute -top-2.5 -right-2.5 flex size-8 items-center justify-center rounded-full border-2 border-border-strong bg-card text-foreground hover:bg-secondary disabled:opacity-50"
            >
              <X aria-hidden="true" className="size-4" strokeWidth={3} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** What a capture told, as a reminder while it is filed: its text, then its photos and files. */
export function Told({ capture }: { capture: Capture }) {
  const files = useCaptureFiles([capture.id]);
  const shown = useShownCaptureFiles(files.data ?? []);
  const text = capture.raw_text.trim();
  return (
    <div className="flex flex-col gap-3">
      {text !== '' && (
        <blockquote className="line-clamp-3 border-l-4 border-border-strong pl-4 whitespace-pre-line text-muted-foreground">
          {text}
        </blockquote>
      )}
      <FileStrip files={shown} />
    </div>
  );
}
