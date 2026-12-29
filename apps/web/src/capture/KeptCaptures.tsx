import { useQueryClient } from '@tanstack/react-query';
import { CloudUpload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '@/auth/auth-context';
import { sendCapture } from '@/data/queries';
import { sweepFileContents } from '@/lib/kept-files';
import { useOnline } from '@/pwa/online';
import { useServices } from '@/services';
import { keptText } from '@/texts/capture';
import { draftFileIds } from './draft';
import { lastSpaceId } from './last-space';
import { keptFileIds, sendKeptCaptures, useKeptCaptures } from './outbox';

/** A network said to be there may not answer (a train, a weak signal): tried again after this. */
const RETRY_MS = 30_000;

/**
 * The captures told without a network (step 9): sent as soon as it is back, then filed with the AI
 * when they were told for it. Until then, a line says they wait in this browser.
 */
export function KeptCaptures() {
  const auth = useAuth();
  const userId = auth.status === 'signed-in' ? auth.session.user.id : 'anonymous';
  const { repo, api } = useServices();
  const queryClient = useQueryClient();
  const kept = useKeptCaptures(userId);
  const online = useOnline();
  const [attempt, setAttempt] = useState(0);
  const waiting = kept.length;

  // The photos of a capture closed without being sent stay on this device a day, then go.
  useEffect(() => {
    if (auth.status !== 'signed-in') return;
    void sweepFileContents(userId, new Set([...draftFileIds(userId), ...keptFileIds(userId)]));
  }, [auth.status, userId]);

  useEffect(() => {
    if (auth.status !== 'signed-in' || !online || waiting === 0) return;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    void sendKeptCaptures(userId, {
      save: (item) =>
        sendCapture(repo, {
          id: item.captureId,
          text: item.text,
          newId: item.key,
          files: item.files,
        }),
      fileWithAi: (captureId) => api.fileWithAi(captureId, lastSpaceId()),
    }).then(async ({ sent, failed }) => {
      // Captures, sessions, entries the AI changed: everything may have moved.
      if (sent > 0) await queryClient.invalidateQueries();
      if (failed && !stopped) retry = setTimeout(() => setAttempt((count) => count + 1), RETRY_MS);
    });
    return () => {
      stopped = true;
      clearTimeout(retry);
    };
  }, [auth.status, userId, online, waiting, attempt, repo, api, queryClient]);

  if (waiting === 0) return null;
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-xl border-2 border-border bg-card p-4 text-muted-foreground"
    >
      <CloudUpload aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <p>{keptText.waiting(waiting)}</p>
    </div>
  );
}
