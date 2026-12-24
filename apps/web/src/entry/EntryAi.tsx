import type { AiProposal, FieldValue, ProposalEdit } from '@damdipedia/shared';
import { LoaderCircle, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Loading, LoadError, Problem } from '@/components/common';
import { LineItem } from '@/components/LineItem';
import { Button } from '@/components/ui/button';
import { formatFieldValue, proposedValues } from '@/capture/proposal-lines';
import {
  useDecideEntryProposals,
  useProposalsById,
  useUndoEntryProposals,
  type EntryAiKind,
} from '@/data/queries';
import { repoErrorCode } from '@/data/repo';
import { ApiError } from '@/lib/api';
import { common } from '@/texts/common';
import { entryAiText } from '@/texts/entries';
import { describeError } from '@/texts/errors';
import { DocPreview } from './DocPreview';
import { FieldInput } from './FieldInput';

/**
 * The AI on an entry (spec 6.5): Étoffer fills empty fields and proposes links, from the base
 * only; a rewrite puts the text in order, the original kept. What the settings let the AI do alone
 * is done at once; the rest is reviewed here. Everything can be undone.
 */
export type EntryAiState =
  | { name: 'idle' }
  | { name: 'working'; kind: EntryAiKind }
  | { name: 'failed'; kind: EntryAiKind; error: unknown }
  | { name: 'nothing'; kind: EntryAiKind; clean: boolean }
  | { name: 'review'; kind: EntryAiKind; ids: string[] }
  | { name: 'done'; kind: EntryAiKind; ids: string[] };

/** The sentence for an error of the AI or of the base. */
function entryAiError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return describeError(error);
}

function Panel({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose?: () => void;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby="entry-ai-title"
      className="flex flex-col gap-4 rounded-2xl border-2 border-border-strong bg-card p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id="entry-ai-title" className="pt-1.5 text-lg font-extrabold">
          {title}
        </h2>
        {onClose && (
          <Button variant="ghost" size="icon" aria-label={entryAiText.close} onClick={onClose}>
            <X aria-hidden="true" className="size-5" />
          </Button>
        )}
      </div>
      {children}
    </section>
  );
}

function Why({ proposal }: { proposal: AiProposal }) {
  if (!proposal.quote && !proposal.reason) return null;
  return (
    <div className="flex flex-col gap-1">
      {proposal.quote && (
        <p className="text-sidebar-foreground">{entryAiText.quote(proposal.quote)}</p>
      )}
      {proposal.reason && <p className="text-sm text-muted-foreground">{proposal.reason}</p>}
    </div>
  );
}

function titleOf(kind: EntryAiKind): string {
  return kind === 'enrich' ? entryAiText.enrichTitle : entryAiText.rewriteTitle;
}

export interface EntryAiPanelProps {
  state: EntryAiState;
  setState: (state: EntryAiState) => void;
  /** Asks the AI again. */
  onRun: (kind: EntryAiKind) => void;
  /** Reads the entry again once the AI changed it, and shows it. */
  reload: () => Promise<void>;
}

export function EntryAiPanel(props: EntryAiPanelProps) {
  const { state, setState, onRun } = props;
  const close = () => setState({ name: 'idle' });

  switch (state.name) {
    case 'idle':
      return null;
    case 'working':
      return (
        <Panel title={titleOf(state.kind)}>
          <p role="status" className="flex items-center gap-3 text-muted-foreground">
            <LoaderCircle
              aria-hidden="true"
              className="size-5 shrink-0 animate-spin motion-reduce:animate-none"
            />
            {state.kind === 'enrich' ? entryAiText.enrichWorking : entryAiText.rewriteWorking}
          </p>
        </Panel>
      );
    case 'failed':
      return (
        <Panel title={titleOf(state.kind)} onClose={close}>
          <Problem>{entryAiError(state.error)}</Problem>
          <Button variant="outline" className="self-start" onClick={() => onRun(state.kind)}>
            {entryAiText.retry}
          </Button>
        </Panel>
      );
    case 'nothing':
      return (
        <Panel title={titleOf(state.kind)} onClose={close}>
          <p role="status" className="text-sidebar-foreground">
            {state.clean ? entryAiText.alreadyClean : entryAiText.nothing}
          </p>
        </Panel>
      );
    case 'review':
    case 'done':
      return <ProposalsPanel {...props} state={state} />;
  }
}

function ProposalsPanel({
  state,
  setState,
  reload,
}: EntryAiPanelProps & { state: Extract<EntryAiState, { name: 'review' | 'done' }> }) {
  const proposals = useProposalsById(state.ids);
  const close = () => setState({ name: 'idle' });

  if (proposals.isPending || proposals.isError) {
    return (
      <Panel title={titleOf(state.kind)} onClose={close}>
        {proposals.isPending ? (
          <Loading />
        ) : (
          <LoadError error={proposals.error} onRetry={() => void proposals.refetch()} />
        )}
      </Panel>
    );
  }
  if (state.name === 'done') {
    return (
      <DonePanel state={state} proposals={proposals.data} setState={setState} reload={reload} />
    );
  }
  if (state.kind === 'rewrite') {
    return (
      <RewriteReview state={state} proposals={proposals.data} setState={setState} reload={reload} />
    );
  }
  return (
    <EnrichReview state={state} proposals={proposals.data} setState={setState} reload={reload} />
  );
}

interface StepProps {
  state: Extract<EntryAiState, { name: 'review' | 'done' }>;
  proposals: AiProposal[];
  setState: (state: EntryAiState) => void;
  reload: () => Promise<void>;
}

/** What the AI did: so many fields filled, so many links. */
function enrichParts(applied: readonly AiProposal[]): string[] {
  const filled = applied
    .filter((proposal) => proposal.op === 'update_entry')
    .reduce((count, proposal) => {
      const keys = proposal.result?.filled;
      return count + (keys && typeof keys === 'object' ? Object.keys(keys).length : 0);
    }, 0);
  const linked = applied.filter((proposal) => proposal.op === 'link').length;
  return [
    ...(filled > 0 ? [entryAiText.filled(filled)] : []),
    ...(linked > 0 ? [entryAiText.linked(linked)] : []),
  ];
}

/** After a decision: the done panel if something was applied, else nothing more to show. */
async function afterDecision(
  { state, setState, reload }: Pick<StepProps, 'state' | 'setState' | 'reload'>,
  applied: boolean,
) {
  await reload();
  setState(applied ? { name: 'done', kind: state.kind, ids: state.ids } : { name: 'idle' });
}

function EnrichReview({ state, proposals, setState, reload }: StepProps) {
  const decide = useDecideEntryProposals();
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [edits, setEdits] = useState<Record<string, ProposalEdit>>({});
  const pending = proposals.filter((proposal) => proposal.status === 'pending');
  const automatic = proposals.filter((proposal) => proposal.status === 'applied');
  // Proposed by an action of the user (step 7): its name is kept with them.
  const actionName = proposals.find((proposal) => proposal.preview.note)?.preview.note ?? null;
  const accepted = pending
    .filter((proposal) => !unchecked.has(proposal.id))
    .map((proposal) => proposal.id);

  let validateLabel: string = entryAiText.validateSome(accepted.length);
  if (accepted.length === 0) validateLabel = entryAiText.ignoreAll;
  else if (accepted.length === pending.length) validateLabel = entryAiText.validateAll;

  function toggle(set: ReadonlySet<string>, key: string, on: boolean): ReadonlySet<string> {
    const next = new Set(set);
    if (on) next.add(key);
    else next.delete(key);
    return next;
  }

  function editField(proposal: AiProposal, key: string, value: FieldValue | undefined) {
    setEdits((current) => ({ ...current, [proposal.id]: { fields: { [key]: value ?? null } } }));
  }

  async function submit(chosen: string[]) {
    try {
      // An emptied value means "do not fill this field": the proposal is refused.
      const kept = chosen.filter((id) => {
        const values = edits[id]?.fields;
        return !values || Object.values(values).some((value) => value !== null);
      });
      await decide.mutateAsync({
        ids: pending.map((proposal) => proposal.id),
        accepted: kept,
        edits,
      });
      await afterDecision({ state, setState, reload }, kept.length > 0 || automatic.length > 0);
    } catch {
      // Shown below from the mutation state.
    }
  }

  function line(proposal: AiProposal) {
    const id = `entry-ai-line-${proposal.id}`;
    const shared = {
      id,
      checked: !unchecked.has(proposal.id),
      onCheckedChange: (on: boolean) => setUnchecked((set) => toggle(set, proposal.id, !on)),
      open: open.has(proposal.id),
      onOpenChange: (on: boolean) => setOpen((set) => toggle(set, proposal.id, on)),
    };
    if (proposal.op === 'link') {
      return (
        <LineItem
          key={proposal.id}
          {...shared}
          label={entryAiText.linkLine(proposal.preview.title || common.untitled)}
          detail={proposal.preview.type_name ?? undefined}
        >
          <Why proposal={proposal} />
        </LineItem>
      );
    }
    const values = proposedValues(proposal, edits[proposal.id]);
    const def = proposal.preview.fields[0];
    if (!def) return null;
    const value = formatFieldValue(def, values[def.key], proposal.preview.titles) ?? '—';
    // An action may change a value given already: the one before shows.
    const before = formatFieldValue(def, proposal.preview.before[def.key], proposal.preview.titles);
    return (
      <LineItem
        key={proposal.id}
        {...shared}
        label={entryAiText.fieldLine(def.label, value)}
        {...(before ? { detail: entryAiText.before(before) } : {})}
      >
        <Why proposal={proposal} />
        <FieldInput
          idPrefix={`${id}-field`}
          def={def}
          raw={values[def.key]}
          onChange={(next) => editField(proposal, def.key, next)}
        />
      </LineItem>
    );
  }

  return (
    <Panel title={actionName ? entryAiText.actionTitle(actionName) : entryAiText.enrichTitle}>
      <p className="text-muted-foreground">
        {actionName ? entryAiText.actionIntro : entryAiText.enrichIntro}
      </p>
      {pending.length > 0 && <ul className="flex flex-col gap-3">{pending.map(line)}</ul>}
      {automatic.length > 0 && (
        <p className="text-sidebar-foreground">
          <span className="text-muted-foreground">{entryAiText.alreadyDone}</span>{' '}
          {entryAiText.alreadyDoneParts(enrichParts(automatic))}
        </p>
      )}
      {decide.isError && <Problem>{entryAiError(decide.error)}</Problem>}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button
          disabled={decide.isPending}
          variant={accepted.length === 0 ? 'outline' : 'primary'}
          onClick={() => void submit(accepted)}
        >
          {decide.isPending ? entryAiText.validating : validateLabel}
        </Button>
        {accepted.length > 0 && (
          <Button variant="link" disabled={decide.isPending} onClick={() => void submit([])}>
            {entryAiText.ignore}
          </Button>
        )}
      </div>
    </Panel>
  );
}

function RewriteReview({ state, proposals, setState, reload }: StepProps) {
  const decide = useDecideEntryProposals();
  const proposal = proposals.find((candidate) => candidate.op === 'rewrite_entry');
  const waiting = proposal?.status === 'pending';
  const outdated = decide.isError && repoErrorCode(decide.error) === 'entry_changed';

  async function submit(take: boolean) {
    if (!proposal) return;
    try {
      await decide.mutateAsync({
        ids: [proposal.id],
        accepted: take ? [proposal.id] : [],
        edits: {},
      });
      await afterDecision({ state, setState, reload }, take);
    } catch {
      // Shown below from the mutation state.
    }
  }

  if (!proposal || !waiting) {
    // Decided elsewhere meanwhile.
    return (
      <Panel title={entryAiText.rewriteTitle} onClose={() => setState({ name: 'idle' })}>
        <p>{entryAiText.rewriteDone}</p>
      </Panel>
    );
  }

  return (
    <Panel title={entryAiText.rewriteTitle}>
      <p className="text-muted-foreground">{entryAiText.rewriteIntro}</p>
      <div className="max-h-[420px] overflow-y-auto rounded-xl border-2 border-border bg-background px-5 py-4">
        <DocPreview doc={proposal.payload.content} />
      </div>
      {decide.isError && <Problem>{entryAiError(decide.error)}</Problem>}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button disabled={decide.isPending || outdated} onClick={() => void submit(true)}>
          {decide.isPending ? entryAiText.replacing : entryAiText.replace}
        </Button>
        <Button variant="link" disabled={decide.isPending} onClick={() => void submit(false)}>
          {entryAiText.keepMine}
        </Button>
      </div>
    </Panel>
  );
}

function DonePanel({ state, proposals, setState, reload }: StepProps) {
  const undo = useUndoEntryProposals();
  const applied = proposals.filter((proposal) => proposal.status === 'applied');

  async function cancel() {
    try {
      await undo.mutateAsync(state.ids);
      await reload();
      // Everything waits again: the choice comes back.
      setState({ name: 'review', kind: state.kind, ids: state.ids });
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <Panel title={titleOf(state.kind)} onClose={() => setState({ name: 'idle' })}>
      <p role="status" className="text-sidebar-foreground">
        {state.kind === 'rewrite'
          ? entryAiText.rewriteDone
          : entryAiText.enrichDone(enrichParts(applied))}
      </p>
      {undo.isError && <Problem>{entryAiError(undo.error)}</Problem>}
      <Button
        variant="link"
        className="self-start"
        disabled={undo.isPending || applied.length === 0}
        onClick={() => void cancel()}
      >
        {undo.isPending ? entryAiText.undoing : entryAiText.undo}
      </Button>
    </Panel>
  );
}
