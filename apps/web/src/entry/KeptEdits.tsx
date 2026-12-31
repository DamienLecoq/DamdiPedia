import { useQueryClient } from '@tanstack/react-query';
import { CloudUpload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth, useUserId } from '@/auth/auth-context';
import { Button } from '@/components/ui/button';
import { useOnline } from '@/pwa/online';
import { useServices } from '@/services';
import { entriesText, keptEditsText } from '@/texts/entries';
import {
  changeReads,
  EDIT_READS,
  followKeptChanges,
  followKeptEdit,
  giveUpReads,
  readAgain,
} from './follow-kept';
import {
  changeId,
  onChangesSentElsewhere,
  sendKeptChanges,
  useKeptChanges,
  type KeptChange,
} from './kept-changes';
import {
  dismissEditNotice,
  onEditsSentElsewhere,
  sendKeptEdits,
  useEditNotices,
  useKeptEdits,
  type KeptEdit,
} from './kept-edits';
import { useHeld } from './useHeld';

/** A network said to be there may not answer (a train, a weak signal): tried again after this. */
const RETRY_MS = 30_000;

/** What the changes kept here are about, each named once: entries, skills, tier lists. */
function namesOf(edits: readonly KeptEdit[], changes: readonly KeptChange[]): string[] {
  const names = new Map(edits.map((edit) => [edit.entryId, edit.title]));
  for (const change of changes) {
    const id = change.kind === 'check' ? change.skillId : change.viewId;
    if (!names.has(id)) names.set(id, change.title);
  }
  return [...names.values()].map((name) => name.trim() || entriesText.untitled);
}

/**
 * Sends what was changed on this device (step 13): the entries, the things to know checked, the
 * entries placed in tier lists. Right after each gesture, or as soon as the network is back.
 * While it cannot, a line says what waits in this browser; once sent, what had changed elsewhere
 * meanwhile is said, kept in the history.
 */
export function KeptEdits() {
  const auth = useAuth();
  const userId = useUserId();
  const { repo } = useServices();
  const queryClient = useQueryClient();
  const edits = useKeptEdits(userId);
  const changes = useKeptChanges(userId);
  const notices = useEditNotices(userId);
  const online = useOnline();
  const held = useHeld(userId);
  const [attempt, setAttempt] = useState(0);
  // Any change kept sends again, the newest changes after the oldest.
  const signature = [
    ...edits.map((edit) => `${edit.entryId}:${edit.rev}`),
    ...changes.map((change) => `${changeId(change)}:${change.rev}`),
  ].join(' ');

  useEffect(() => {
    if (auth.status !== 'signed-in' || !online || signature === '') return;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const send = async () => {
      // The levels chosen before the things checked: a rule that starts a skill when one of them
      // is checked leaves a level already chosen.
      const entries = await sendKeptEdits(userId, {
        apply: async (edit) => {
          const result = await repo.applyKeptEdit(edit.entryId, edit.base, edit.patch, edit.at);
          await giveUpReads(queryClient, EDIT_READS);
          return result;
        },
        applied: (edit, result) => followKeptEdit(queryClient, edit, result),
        gone: () => readAgain(queryClient, EDIT_READS),
      });
      const others = await sendKeptChanges(userId, {
        apply: async (sent) => {
          await repo.applyKeptChanges({
            checks: sent.flatMap((change) =>
              change.kind === 'check' ? [{ id: change.id, done: change.done, at: change.at }] : [],
            ),
            places: sent.flatMap((change) =>
              change.kind === 'place'
                ? [
                    {
                      view_id: change.viewId,
                      entry_id: change.entryId,
                      tier: change.tier,
                      rank: change.rank,
                    },
                  ]
                : [],
            ),
          });
          await giveUpReads(queryClient, changeReads(sent));
        },
        applied: (sent) => followKeptChanges(queryClient, sent),
      });
      if ((entries.failed || others.failed) && !stopped) {
        retry = setTimeout(() => setAttempt((count) => count + 1), RETRY_MS);
      }
    };
    void send();
    return () => {
      stopped = true;
      clearTimeout(retry);
    };
  }, [auth.status, userId, online, signature, attempt, repo, queryClient]);

  useEffect(() => {
    const stopEdits = onEditsSentElsewhere(userId, (sent) => {
      for (const edit of sent) followKeptEdit(queryClient, edit, null);
    });
    const stopChanges = onChangesSentElsewhere(userId, (sent) =>
      followKeptChanges(queryClient, sent),
    );
    return () => {
      stopEdits();
      stopChanges();
    };
  }, [userId, queryClient]);

  const waiting = held ? namesOf(edits, changes) : [];
  if (waiting.length === 0 && notices.length === 0) return null;
  return (
    <>
      {waiting.length > 0 && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border-2 border-border bg-card p-4 text-muted-foreground"
        >
          <CloudUpload aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          <p>{keptEditsText.waiting(waiting)}</p>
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
