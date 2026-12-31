import { useQueryClient } from '@tanstack/react-query';
import { CloudUpload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '@/auth/auth-context';
import { Button } from '@/components/ui/button';
import { queryKeys } from '@/data/queries';
import { useOnline } from '@/pwa/online';
import { useServices } from '@/services';
import { entriesText, keptEditsText } from '@/texts/entries';
import { dismissEditNotice, sendKeptEdits, useEditNotices, useKeptEdits } from './kept-edits';
import { followEntrySave } from './useAutosave';

/** A network said to be there may not answer (a train, a weak signal): tried again after this. */
const RETRY_MS = 30_000;

/**
 * The entries changed without a network (step 13): sent as soon as it is back, and again when more
 * changes are kept meanwhile. Until then, a line says they wait in this browser; once sent, what
 * changed elsewhere meanwhile is said, kept in the history.
 */
export function KeptEdits() {
  const auth = useAuth();
  const userId = auth.status === 'signed-in' ? auth.session.user.id : 'anonymous';
  const { repo } = useServices();
  const queryClient = useQueryClient();
  const kept = useKeptEdits(userId);
  const notices = useEditNotices(userId);
  const online = useOnline();
  const [attempt, setAttempt] = useState(0);
  // Any change kept sends again, the newest changes after the oldest.
  const signature = kept.map((edit) => `${edit.entryId}:${edit.rev}`).join(' ');

  useEffect(() => {
    if (auth.status !== 'signed-in' || !online || signature === '') return;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    void sendKeptEdits(userId, {
      apply: (edit) => repo.applyKeptEdit(edit.entryId, edit.base, edit.patch),
      applied: (edit, result) => {
        followEntrySave(queryClient, edit.entryId, edit.patch, result.fields);
        void queryClient.invalidateQueries({ queryKey: queryKeys.allDays });
        if (result.conflict) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.versions(edit.entryId) });
        }
      },
    }).then(({ failed }) => {
      if (failed && !stopped) retry = setTimeout(() => setAttempt((count) => count + 1), RETRY_MS);
    });
    return () => {
      stopped = true;
      clearTimeout(retry);
    };
  }, [auth.status, userId, online, signature, attempt, repo, queryClient]);

  if (kept.length === 0 && notices.length === 0) return null;
  return (
    <>
      {kept.length > 0 && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border-2 border-border bg-card p-4 text-muted-foreground"
        >
          <CloudUpload aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          <p>{keptEditsText.waiting(kept.map((edit) => edit.title || entriesText.untitled))}</p>
        </div>
      )}
      {notices.map((notice) => {
        const title = notice.title || entriesText.untitled;
        return (
          <div
            key={notice.entryId}
            role="status"
            className="flex flex-col items-start gap-3 rounded-xl border-2 border-destructive-border bg-destructive-surface p-4 text-destructive"
          >
            <p>
              {notice.kind === 'conflict'
                ? keptEditsText.conflict(title)
                : keptEditsText.gone(title)}
            </p>
            <div className="flex flex-wrap items-center gap-4">
              {notice.kind === 'conflict' && (
                <Link
                  to={`/fiches/${notice.entryId}`}
                  className="font-bold text-info underline underline-offset-4"
                >
                  {keptEditsText.open}
                </Link>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => dismissEditNotice(userId, notice.entryId)}
              >
                {keptEditsText.dismiss}
              </Button>
            </div>
          </div>
        );
      })}
    </>
  );
}
