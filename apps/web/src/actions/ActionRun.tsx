import { X } from 'lucide-react';
import { Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import type { MemoryAnswer } from '@/data/queries';
import { ApiError } from '@/lib/api';
import { AnswerText, MemorySteps, ModeBadge, Widen } from '@/search/MemoryAnswer';
import { actionsText } from '@/texts/actions';
import { memoryText } from '@/texts/memory';
import { describeError } from '@/texts/errors';

/**
 * An action run on the entry (spec 8.11): what the Memory does, then its answer with its sources
 * as chips. An answer from the base only can be widened to general knowledge.
 */
export function ActionRun({
  name,
  state,
  create,
  onWiden,
  onRetry,
  onClose,
}: {
  name: string;
  state: MemoryAnswer;
  /** An action that creates an entry: its type (null: none to create it with), and the gesture. */
  create?: {
    typeName: string | null;
    pending: boolean;
    error: unknown;
    onCreate: () => void;
  };
  onWiden: () => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const done = state.status === 'done';
  return (
    <section
      aria-label={actionsText.running(name)}
      className="flex flex-col gap-4 rounded-2xl border-2 border-border bg-card p-5"
    >
      <div className="flex items-start gap-3">
        <h2 className="min-w-0 flex-1 text-lg font-extrabold break-words">{name}</h2>
        <Button
          variant="ghost"
          size="sm"
          className="-mt-1 -mr-1 size-9 shrink-0 px-0"
          aria-label={actionsText.close}
          onClick={onClose}
        >
          <X aria-hidden="true" className="size-5" />
        </Button>
      </div>
      {state.status !== 'done' && <MemorySteps state={state} />}
      {state.status === 'error' && (
        <Problem onRetry={onRetry}>
          {state.error instanceof ApiError ? state.error.message : describeError(state.error)}
        </Problem>
      )}
      {state.answer !== null && (
        <div aria-label={memoryText.answer} role="group" className="flex flex-col gap-3">
          <ModeBadge state={state} />
          <AnswerText text={state.answer} sources={state.sources} onOpen={() => undefined} />
          {state.mode === 'base' && done && <Widen onWiden={onWiden} />}
        </div>
      )}
      {state.proposals && (
        <p className="font-bold">
          {state.proposals.pending > 0
            ? actionsText.proposalsWaiting(state.proposals.pending)
            : state.proposals.applied > 0
              ? actionsText.proposalsApplied(state.proposals.applied)
              : actionsText.proposalsNone}
        </p>
      )}
      {create && done && state.answer !== null && (
        <div className="flex flex-col gap-3 border-t-2 border-border pt-4">
          {create.typeName === null ? (
            <Problem>{actionsText.noType}</Problem>
          ) : (
            <>
              <p className="text-muted-foreground">{actionsText.willCreate(create.typeName)}</p>
              {create.error !== null && <Problem>{describeError(create.error)}</Problem>}
              <Button className="self-start" disabled={create.pending} onClick={create.onCreate}>
                {actionsText.create}
              </Button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
