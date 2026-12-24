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
  onWiden,
  onRetry,
  onClose,
}: {
  name: string;
  state: MemoryAnswer;
  onWiden: () => void;
  onRetry: () => void;
  onClose: () => void;
}) {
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
          {state.mode === 'base' && <Widen onWiden={onWiden} />}
        </div>
      )}
    </section>
  );
}
