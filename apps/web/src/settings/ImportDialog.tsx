import { exportSummary, type ImportMode } from '@damdipedia/shared';
import { useQueryClient } from '@tanstack/react-query';
import { FolderOpen, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import { Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { buildExportZip } from '@/export/build-zip';
import { download } from '@/export/download';
import {
  importBackup,
  NotABackupError,
  readFolderBackup,
  readZipBackup,
  type BackupArchive,
  type ImportResult,
} from '@/export/import-backup';
import { formatOnDay } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { useServices } from '@/services';
import { describeError } from '@/texts/errors';
import { importText } from '@/texts/export';

type ImportState =
  | { step: 'choose'; problem: string | null }
  | { step: 'reading' }
  | { step: 'review'; archive: BackupArchive; mode: ImportMode }
  | { step: 'running'; archive: BackupArchive; mode: ImportMode; status: string }
  | { step: 'done'; result: ImportResult; savedAs: string | null }
  | { step: 'failed'; archive: BackupArchive; mode: ImportMode; error: unknown };

const START: ImportState = { step: 'choose', problem: null };

/**
 * « Importer une sauvegarde » (docs/plan.md): a guided screen. The backup is read and described
 * first; nothing is written before the person chooses how to import it.
 */
export function ImportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { repo } = useServices();
  const queryClient = useQueryClient();
  const [state, setState] = useState<ImportState>(START);
  const zipInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const running = state.step === 'running' || state.step === 'reading';

  function close(next: boolean) {
    if (running) return;
    onOpenChange(next);
    if (!next) setState(START);
  }

  async function read(reader: () => Promise<BackupArchive>) {
    setState({ step: 'reading' });
    try {
      setState({ step: 'review', archive: await reader(), mode: 'add' });
    } catch (error) {
      setState({
        step: 'choose',
        problem: error instanceof NotABackupError ? importText.notABackup : describeError(error),
      });
    }
  }

  function onZip(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void read(() => readZipBackup(file));
  }

  function onFolder(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    if (files.length > 0) void read(() => readFolderBackup(files));
  }

  async function run(archive: BackupArchive, mode: ImportMode) {
    const status = (text: string) => setState({ step: 'running', archive, mode, status: text });
    let savedAs: string | null = null;
    try {
      if (mode === 'replace') {
        // The state of now is kept before anything is deleted.
        status(importText.exporting);
        const zip = await buildExportZip(repo);
        download(zip.blob, zip.name);
        savedAs = zip.name;
      }
      const result = await importBackup(repo, archive, mode, (progress) =>
        status(
          progress.step === 'rows'
            ? importText.importing
            : importText.files(progress.done, progress.total),
        ),
      );
      await queryClient.invalidateQueries();
      setState({ step: 'done', result, savedAs });
    } catch (error) {
      setState({ step: 'failed', archive, mode, error });
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {state.step === 'done' ? importText.doneTitle : importText.title}
          </DialogTitle>
          {(state.step === 'choose' || state.step === 'reading') && (
            <DialogDescription>{importText.intro}</DialogDescription>
          )}
        </DialogHeader>

        <input
          ref={zipInput}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          data-testid="import-zip"
          onChange={onZip}
        />
        <input
          ref={folderInput}
          type="file"
          className="hidden"
          data-testid="import-folder"
          onChange={onFolder}
          webkitdirectory=""
        />

        {state.step === 'choose' && (
          <>
            {state.problem && <Problem>{state.problem}</Problem>}
            <DialogFooter>
              <Button variant="outline" onClick={() => folderInput.current?.click()}>
                <FolderOpen aria-hidden="true" />
                {importText.pickFolder}
              </Button>
              <Button onClick={() => zipInput.current?.click()}>
                <Upload aria-hidden="true" />
                {importText.pickZip}
              </Button>
            </DialogFooter>
          </>
        )}

        {state.step === 'reading' && (
          <p role="status" className="text-muted-foreground">
            {importText.reading}
          </p>
        )}

        {(state.step === 'review' || state.step === 'running' || state.step === 'failed') && (
          <Review
            archive={state.archive}
            mode={state.mode}
            disabled={state.step === 'running'}
            onMode={(mode) => state.step === 'review' && setState({ ...state, mode })}
          />
        )}

        {state.step === 'running' && (
          <p role="status" className="text-muted-foreground">
            {state.status}
          </p>
        )}

        {state.step === 'failed' && (
          <Problem onRetry={() => void run(state.archive, state.mode)}>
            {describeError(state.error)}
          </Problem>
        )}

        {state.step === 'review' && (
          <DialogFooter>
            <Button variant="outline" onClick={() => setState(START)}>
              {importText.otherBackup}
            </Button>
            <Button onClick={() => void run(state.archive, state.mode)}>
              {state.mode === 'add' ? importText.runAdd : importText.runReplace}
            </Button>
          </DialogFooter>
        )}

        {state.step === 'done' && (
          <>
            <p role="status">
              {importText.done(
                state.result.counts.entries ?? 0,
                state.result.counts.spaces ?? 0,
                state.result.stored,
              )}
            </p>
            {state.savedAs && (
              <p className="text-muted-foreground">{importText.savedFirst(state.savedAs)}</p>
            )}
            {state.result.missing.length > 0 && (
              <Problem>{importText.missing(state.result.missing)}</Problem>
            )}
            <DialogFooter>
              <Button onClick={() => close(false)}>{importText.close}</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Review({
  archive,
  mode,
  disabled,
  onMode,
}: {
  archive: BackupArchive;
  mode: ImportMode;
  disabled: boolean;
  onMode: (mode: ImportMode) => void;
}) {
  const summary = exportSummary(archive.data.tables);
  const day = archive.data.exportedAt ? formatOnDay(archive.data.exportedAt) : '';
  const options: { value: ImportMode; label: string; hint: string }[] = [
    { value: 'add', label: importText.add, hint: importText.addHint },
    { value: 'replace', label: importText.replace, hint: importText.replaceHint },
  ];
  return (
    <div className="flex flex-col gap-3">
      <p>
        {day ? importText.summary(archive.name, day) : `${archive.name}.`}{' '}
        {importText.counts(summary.spaces, summary.entries, summary.sessions, summary.files)}
      </p>
      <fieldset className="flex flex-col gap-2" disabled={disabled}>
        <legend className="mb-1 font-semibold">{importText.summaryTitle}</legend>
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              'flex cursor-pointer gap-3 rounded-xl border-2 p-3',
              mode === option.value ? 'border-foreground' : 'border-border',
            )}
          >
            <input
              type="radio"
              name="import-mode"
              value={option.value}
              checked={mode === option.value}
              onChange={() => onMode(option.value)}
              className="mt-1 size-4"
            />
            <span className="flex flex-col">
              <span className="font-semibold">{option.label}</span>
              <span className="text-muted-foreground">{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}
