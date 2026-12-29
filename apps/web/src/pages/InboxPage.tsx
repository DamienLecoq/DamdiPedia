import type { Capture } from '@damdipedia/shared';
import { useState } from 'react';
import { FileStrip } from '@/capture/CaptureFiles';
import { useShownCaptureFiles } from '@/capture/shown-files';
import { CaptureFlow } from '@/capture/CaptureFlow';
import { LoadError, Loading, PageTitle } from '@/components/common';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyCard } from '@/components/EmptyCard';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useCaptureFiles, useDiscardCapture, usePendingCaptures } from '@/data/queries';
import { formatMoment } from '@/lib/dates';
import { inboxText } from '@/texts/capture';
import { describeError } from '@/texts/errors';

/** "À ranger": what was told and not filed yet (spec 7). Nothing there is ever lost. */
export function InboxPage() {
  const captures = usePendingCaptures();
  const discard = useDiscardCapture();
  const [filing, setFiling] = useState<Capture | null>(null);
  const [discarding, setDiscarding] = useState<Capture | null>(null);
  // The photos and files of all the captures shown, in one read.
  const files = useCaptureFiles((captures.data ?? []).map((capture) => capture.id));
  const shown = useShownCaptureFiles(files.data ?? []);
  const captureOf = new Map((files.data ?? []).map((file) => [file.id, file.capture_id]));

  let body;
  if (captures.isPending) body = <Loading />;
  else if (captures.isError)
    body = <LoadError error={captures.error} onRetry={() => void captures.refetch()} />;
  else if (captures.data.length === 0) body = <EmptyCard>{inboxText.empty}</EmptyCard>;
  else
    body = (
      <ul className="flex flex-col gap-4">
        {captures.data.map((capture) => {
          const toldId = `told-${capture.id}`;
          const waiting = capture.status === 'proposed';
          return (
            <li
              key={capture.id}
              className="flex flex-col gap-3 rounded-2xl border-2 border-border bg-card p-6"
            >
              <p id={toldId} className="text-sm font-extrabold text-muted-foreground">
                {inboxText.told(formatMoment(capture.created_at))}
              </p>
              {capture.raw_text.trim() !== '' && (
                <p className="line-clamp-4 whitespace-pre-line">{capture.raw_text.trim()}</p>
              )}
              <FileStrip files={shown.filter((file) => captureOf.get(file.id) === capture.id)} />
              {waiting && (
                <p className="text-[15px] font-extrabold text-sidebar-foreground">
                  {inboxText.waiting}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <Button
                  variant="outline"
                  size="sm"
                  aria-describedby={toldId}
                  onClick={() => setFiling(capture)}
                >
                  {waiting ? inboxText.review : inboxText.file}
                </Button>
                {/* Its session exists: refusing the proposals is done on the review screen. */}
                {!waiting && (
                  <Button
                    variant="link"
                    aria-describedby={toldId}
                    onClick={() => {
                      discard.reset();
                      setDiscarding(capture);
                    }}
                  >
                    {inboxText.discard}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    );

  return (
    <>
      <div className="flex flex-col gap-2">
        <PageTitle>{inboxText.title}</PageTitle>
        <p className="text-muted-foreground">{inboxText.intro}</p>
      </div>
      {body}

      <Dialog open={filing !== null} onOpenChange={(open) => !open && setFiling(null)}>
        <DialogContent aria-describedby={undefined}>
          {filing && (
            <CaptureFlow
              key={filing.id}
              idPrefix="inbox"
              capture={filing}
              onClose={() => setFiling(null)}
              heading={(title) => <DialogTitle className="pr-8">{title}</DialogTitle>}
            />
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={discarding !== null}
        onOpenChange={(open) => !open && setDiscarding(null)}
        title={inboxText.discardTitle}
        body={inboxText.discardBody}
        confirmLabel={inboxText.discard}
        busy={discard.isPending}
        problem={discard.isError ? describeError(discard.error) : undefined}
        onConfirm={() => {
          if (!discarding) return;
          discard.mutate(discarding.id, { onSuccess: () => setDiscarding(null) });
        }}
      />
    </>
  );
}
