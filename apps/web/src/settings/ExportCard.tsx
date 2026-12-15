import { Download, Upload } from 'lucide-react';
import { useState } from 'react';
import { Card, CardTitle, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import { buildExportZip, type ExportProgress } from '@/export/build-zip';
import { download } from '@/export/download';
import { formatBytes } from '@/lib/numbers';
import { useServices } from '@/services';
import { describeError } from '@/texts/errors';
import { exportText, importText } from '@/texts/export';
import { ImportDialog } from './ImportDialog';

type ExportState =
  | { step: 'idle' }
  | { step: 'running'; progress: ExportProgress | null }
  | { step: 'done'; name: string; size: number; missing: number }
  | { step: 'failed'; error: unknown };

/** « Tout exporter » (spec 13, P10): the account's data, readable without the app. */
export function ExportCard() {
  const { repo } = useServices();
  const [state, setState] = useState<ExportState>({ step: 'idle' });
  const [importing, setImporting] = useState(false);
  const running = state.step === 'running';

  async function run() {
    setState({ step: 'running', progress: null });
    try {
      const zip = await buildExportZip(repo, (progress) =>
        setState({ step: 'running', progress: progress.total > 0 ? progress : null }),
      );
      download(zip.blob, zip.name);
      setState({ step: 'done', name: zip.name, size: zip.blob.size, missing: zip.missing.length });
    } catch (error) {
      setState({ step: 'failed', error });
    }
  }

  return (
    <Card labelledBy="donnees">
      <CardTitle id="donnees">{exportText.title}</CardTitle>
      <p className="text-muted-foreground">{exportText.intro}</p>
      <p className="text-muted-foreground">{exportText.backup}</p>
      <Button
        variant="outline"
        className="self-start"
        disabled={running}
        onClick={() => void run()}
      >
        <Download aria-hidden="true" />
        {exportText.action}
      </Button>
      <Button variant="outline" className="self-start" onClick={() => setImporting(true)}>
        <Upload aria-hidden="true" />
        {importText.open}
      </Button>
      <ImportDialog open={importing} onOpenChange={setImporting} />
      <div role="status" className="text-muted-foreground empty:hidden">
        {state.step === 'running' &&
          (state.progress
            ? exportText.reading(state.progress.done, state.progress.total)
            : exportText.preparing)}
        {state.step === 'done' && exportText.done(state.name, formatBytes(state.size))}
      </div>
      {state.step === 'done' && state.missing > 0 && (
        <Problem>{exportText.missing(state.missing)}</Problem>
      )}
      {state.step === 'failed' && (
        <Problem onRetry={() => void run()}>{describeError(state.error)}</Problem>
      )}
    </Card>
  );
}
