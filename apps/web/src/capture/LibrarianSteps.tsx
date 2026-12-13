import {
  createdEntryId,
  formatDuration,
  type AiProposal,
  type Capture,
  type FieldValue,
  type ProposalEdit,
} from '@damdipedia/shared';
import { Check, ChevronDown, LoaderCircle } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { FormField, LoadError, Loading, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import {
  useDecideProposals,
  useEntry,
  useProposals,
  useSpaces,
  useUndoDecisions,
  useUnfileCapture,
} from '@/data/queries';
import { FieldInput } from '@/entry/FieldInput';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { captureText, librarianErrors, librarianText } from '@/texts/capture';
import { common } from '@/texts/common';
import { describeError } from '@/texts/errors';
import {
  formatFieldValue,
  lineDetail,
  linkedCreation,
  proposedTitle,
  proposedValues,
  reviewLines,
  usableLinks,
  type ReviewLine,
} from './proposal-lines';

/**
 * Filing with the AI (spec 6.1 and 8.5): the Librarian works, then its proposals are reviewed,
 * checked by default, and applied in one go. Everything can be undone.
 */

type Heading = (title: string) => ReactNode;

function Told({ text }: { text: string }) {
  return (
    <blockquote className="line-clamp-3 border-l-4 border-border-strong pl-4 whitespace-pre-line text-muted-foreground">
      {text.trim()}
    </blockquote>
  );
}

function CheckBadge() {
  return (
    <span
      aria-hidden="true"
      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
    >
      <Check className="size-[22px]" strokeWidth={3} />
    </span>
  );
}

const linkClass = 'font-extrabold text-info underline underline-offset-4 hover:text-[#b8d8ff]';

/** The space and the duration of the session filed by the AI. */
function useSessionPlace(sessionId: string | null) {
  const session = useEntry(sessionId ?? '', sessionId !== null);
  const spaces = useSpaces();
  const spaceId = session.data?.space_ids[0];
  const minutes = session.data?.fields.duration_min;
  return {
    space: spaces.data?.find((space) => space.id === spaceId),
    duration: typeof minutes === 'number' && minutes > 0 ? formatDuration(minutes) : null,
  };
}

/** The code of the `api` Worker's error, and the sentence that explains it. */
function librarianError(error: unknown): { code: string; message: string } {
  const code = error instanceof ApiError ? error.code : '';
  const known = Object.hasOwn(librarianErrors, code)
    ? librarianErrors[code as keyof typeof librarianErrors]
    : undefined;
  return { code, message: known ?? librarianErrors.other };
}

export function ThinkingStep({
  heading,
  capture,
  failed,
  error,
  onRetry,
  onByHand,
  closeLabel,
  onClose,
}: {
  heading: Heading;
  capture: Capture;
  failed: boolean;
  error: unknown;
  onRetry: () => void;
  onByHand: () => void;
  /** Leaves the capture in "À ranger": closes the dialog, or goes back to an empty text. */
  onClose: () => void;
  /** The label of `onClose` once the capture cannot be filed any more. */
  closeLabel: string;
}) {
  if (!failed) {
    return (
      <div className="flex flex-col gap-4">
        {heading(librarianText.thinkingTitle)}
        <Told text={capture.raw_text} />
        <p role="status" className="flex items-center gap-3 text-muted-foreground">
          <LoaderCircle
            aria-hidden="true"
            className="size-5 shrink-0 animate-spin motion-reduce:animate-none"
          />
          {librarianText.thinking}
        </p>
      </div>
    );
  }

  const { code, message } = librarianError(error);
  const later = (
    <Button variant="link" onClick={onClose}>
      {librarianText.later}
    </Button>
  );
  let actions: ReactNode;
  if (code === 'capture_filed' || code === 'not_found') {
    // Filed meanwhile, or gone: nothing left to do here.
    actions = (
      <Button variant="outline" autoFocus onClick={onClose}>
        {closeLabel}
      </Button>
    );
  } else if (code === 'ai_quota' || code === 'needs_a_space') {
    // Trying again would fail the same way: filing by hand comes first.
    actions = (
      <>
        <Button autoFocus onClick={onByHand}>
          {captureText.fileByHand}
        </Button>
        {later}
      </>
    );
  } else {
    actions = (
      <>
        <Button autoFocus onClick={onRetry}>
          {librarianText.retry}
        </Button>
        <Button variant="outline" onClick={onByHand}>
          {captureText.fileByHand}
        </Button>
        {later}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {heading(librarianText.failedTitle)}
      <Told text={capture.raw_text} />
      <Problem>{message}</Problem>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">{actions}</div>
    </div>
  );
}

function LineItem({
  id,
  label,
  detail,
  checked,
  onCheckedChange,
  open,
  onOpenChange,
  children,
}: {
  id: string;
  label: string;
  detail?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <li
      className={cn(
        'flex flex-col gap-3 rounded-xl border-2 p-4',
        checked ? 'border-border-strong' : 'border-border',
      )}
    >
      <div className="flex items-start gap-3">
        <Checkbox
          id={id}
          className="mt-0.5 size-6"
          checked={checked}
          aria-describedby={detail ? `${id}-detail` : undefined}
          onChange={(event) => onCheckedChange(event.target.checked)}
        />
        {/* On a phone, "Détails" goes under the text, which keeps the whole width. */}
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1 sm:flex-row sm:gap-3">
          <div className={cn('flex min-w-0 flex-1 flex-col gap-1', !checked && 'opacity-60')}>
            <label id={`${id}-label`} htmlFor={id} className="font-extrabold">
              {label}
            </label>
            {detail && (
              <p id={`${id}-detail`} className="text-[15px] text-muted-foreground">
                {detail}
              </p>
            )}
          </div>
          {children && (
            <Button
              variant="ghost"
              size="sm"
              className="-mb-2 -ml-4 shrink-0 sm:-my-1.5 sm:ml-0"
              aria-expanded={open}
              aria-controls={`${id}-more`}
              aria-describedby={`${id}-label`}
              onClick={() => onOpenChange(!open)}
            >
              {librarianText.details}
              <ChevronDown
                aria-hidden="true"
                className={cn('size-4 transition-transform', open && 'rotate-180')}
              />
            </Button>
          )}
        </div>
      </div>
      {children && open && (
        <div id={`${id}-more`} className="flex flex-col gap-4 border-t-2 border-border pt-4">
          {children}
        </div>
      )}
    </li>
  );
}

function Why({ proposal }: { proposal: AiProposal }) {
  if (!proposal.quote && !proposal.reason) return null;
  return (
    <div className="flex flex-col gap-1">
      {proposal.quote && (
        <p className="text-sidebar-foreground">{librarianText.quote(proposal.quote)}</p>
      )}
      {proposal.reason && <p className="text-sm text-muted-foreground">{proposal.reason}</p>}
    </div>
  );
}

export function ReviewStep({
  heading,
  idPrefix,
  capture,
  onDecided,
  onEditText,
}: {
  heading: Heading;
  idPrefix: string;
  capture: Capture;
  onDecided: () => void;
  onEditText: () => void;
}) {
  const proposals = useProposals(capture.id);
  const place = useSessionPlace(capture.session_entry_id);
  const decide = useDecideProposals();
  const unfile = useUnfileCapture();
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [edits, setEdits] = useState<Record<string, ProposalEdit>>({});
  const busy = decide.isPending || unfile.isPending;

  if (proposals.isPending || proposals.isError) {
    return (
      <div className="flex flex-col gap-4">
        {heading(librarianText.reviewTitle)}
        {proposals.isPending ? (
          <Loading />
        ) : (
          <LoadError error={proposals.error} onRetry={() => void proposals.refetch()} />
        )}
      </div>
    );
  }

  const all = proposals.data;
  const byId = new Map(all.map((proposal) => [proposal.id, proposal]));
  const lines = reviewLines(all);
  const linkLine = lines.find((line) => line.kind === 'links');
  const links = linkLine?.kind === 'links' ? usableLinks(linkLine.links, unchecked) : [];
  // A link line whose entries are all left out disappears with them.
  const visible = lines.filter((line) => line.kind !== 'links' || links.length > 0);
  const kept = visible.filter((line) => !unchecked.has(line.key));
  const accepted = kept.flatMap((line) =>
    line.kind === 'links' ? links.map((link) => link.id) : [line.proposal.id],
  );

  let validateLabel: string = librarianText.validateSome(kept.length);
  if (kept.length === 0) validateLabel = librarianText.keepSessionOnly;
  else if (kept.length === visible.length) validateLabel = librarianText.validateAll;

  function toggle(set: ReadonlySet<string>, key: string, on: boolean): ReadonlySet<string> {
    const next = new Set(set);
    if (on) next.add(key);
    else next.delete(key);
    return next;
  }

  function editTitle(proposal: AiProposal, title: string) {
    setEdits((current) => ({ ...current, [proposal.id]: { ...current[proposal.id], title } }));
  }

  function editField(proposal: AiProposal, key: string, value: FieldValue | undefined) {
    setEdits((current) => {
      const edit = current[proposal.id] ?? {};
      return {
        ...current,
        [proposal.id]: { ...edit, fields: { ...edit.fields, [key]: value ?? null } },
      };
    });
  }

  /**
   * What is sent: for a change, an emptied value means "leave this field as it was", not "empty
   * it": the AI's proposal is dropped, the entry keeps its value.
   */
  function editsToSend(): Record<string, ProposalEdit> {
    return Object.fromEntries(
      Object.entries(edits).map(([id, edit]) => {
        const proposal = byId.get(id);
        if (proposal?.op !== 'update_entry' || !edit.fields) return [id, edit];
        const fields = Object.fromEntries(
          Object.entries(edit.fields).map(([key, value]) => [
            key,
            value ?? (proposal.preview.before[key] as FieldValue | undefined) ?? null,
          ]),
        );
        return [id, { ...edit, fields }];
      }),
    );
  }

  async function validate() {
    try {
      await decide.mutateAsync({ captureId: capture.id, accepted, edits: editsToSend() });
      onDecided();
    } catch {
      // Shown below from the mutation state.
    }
  }

  async function editText() {
    try {
      await unfile.mutateAsync({ id: capture.id, sessionId: capture.session_entry_id });
      onEditText();
    } catch {
      // Shown below from the mutation state.
    }
  }

  function linkTitle(link: AiProposal): string {
    const creation = linkedCreation(link);
    const created = creation ? byId.get(creation) : undefined;
    if (created) return proposedTitle(created, edits[created.id]) || common.untitled;
    return link.preview.title || common.untitled;
  }

  function lineItem(line: ReviewLine) {
    const id = `${idPrefix}-line-${line.key}`;
    const shared = {
      id,
      checked: !unchecked.has(line.key),
      onCheckedChange: (on: boolean) => setUnchecked((set) => toggle(set, line.key, !on)),
      open: open.has(line.key),
      onOpenChange: (on: boolean) => setOpen((set) => toggle(set, line.key, on)),
    };
    if (line.kind === 'links') {
      return (
        <LineItem key={line.key} {...shared} label={librarianText.links(links.map(linkTitle))} />
      );
    }

    const { proposal } = line;
    const edit = edits[proposal.id];
    const values = proposedValues(proposal, edit);
    const fields = proposal.preview.fields.map((def) => (
      <div key={def.key} className="flex flex-col gap-1.5">
        <FieldInput
          idPrefix={`${id}-field`}
          def={def}
          raw={values[def.key]}
          onChange={(value) => editField(proposal, def.key, value)}
        />
        {line.kind === 'update' && (
          <p className="text-sm text-muted-foreground sm:pl-[196px]">
            {(() => {
              const before = formatFieldValue(def, proposal.preview.before[def.key]);
              return before === null ? librarianText.noValueBefore : librarianText.before(before);
            })()}
          </p>
        )}
      </div>
    ));

    if (line.kind === 'create') {
      const title = proposedTitle(proposal, edit);
      return (
        <LineItem
          key={line.key}
          {...shared}
          label={librarianText.create(title || common.untitled)}
          detail={lineDetail(proposal, edit) || undefined}
        >
          <Why proposal={proposal} />
          <FormField label={librarianText.entryTitle} htmlFor={`${id}-title`}>
            <Input
              id={`${id}-title`}
              maxLength={200}
              value={title}
              onChange={(event) => editTitle(proposal, event.target.value)}
            />
          </FormField>
          {fields}
        </LineItem>
      );
    }
    return (
      <LineItem
        key={line.key}
        {...shared}
        label={librarianText.update(proposal.preview.title || common.untitled)}
        detail={lineDetail(proposal, edit) || undefined}
      >
        <Why proposal={proposal} />
        {fields}
      </LineItem>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {heading(librarianText.reviewTitle)}
      <p className="text-muted-foreground">{librarianText.reviewIntro}</p>
      <div className="flex items-start gap-3 rounded-xl bg-secondary p-4">
        <Check aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" strokeWidth={3} />
        <p>{librarianText.session(place.space?.name ?? librarianText.someSpace, place.duration)}</p>
      </div>
      {visible.length > 0 && <ul className="flex flex-col gap-3">{visible.map(lineItem)}</ul>}
      {decide.isError && <Problem>{describeError(decide.error)}</Problem>}
      {unfile.isError && <Problem>{describeError(unfile.error)}</Problem>}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button
          // The one thing to do on this screen: everything is checked by default.
          autoFocus
          disabled={busy}
          onClick={() => void validate()}
        >
          {decide.isPending ? librarianText.validating : validateLabel}
        </Button>
        <Button variant="link" disabled={busy} onClick={() => void editText()}>
          {librarianText.editText}
        </Button>
      </div>
    </div>
  );
}

export function AiDoneStep({
  heading,
  capture,
  onClose,
  onAnother,
  onUndone,
}: {
  heading: Heading;
  capture: Capture;
  onClose: (() => void) | undefined;
  onAnother: () => void;
  /** Back to the review when there were proposals, else back to the text. */
  onUndone: (back: 'review' | 'write') => void;
}) {
  const proposals = useProposals(capture.id);
  const place = useSessionPlace(capture.session_entry_id);
  const undo = useUndoDecisions();
  const unfile = useUnfileCapture();
  const all = proposals.data ?? [];
  const applied = all.filter((proposal) => proposal.status === 'applied');
  const created = applied.filter((proposal) => proposal.op === 'create_entry');
  const changed = applied.filter((proposal) => proposal.op === 'update_entry');
  const linked = applied.filter((proposal) => proposal.op === 'link').length;
  const busy = undo.isPending || unfile.isPending;

  async function cancel() {
    try {
      if (all.length > 0) {
        await undo.mutateAsync(capture.id);
        onUndone('review');
      } else {
        await unfile.mutateAsync({ id: capture.id, sessionId: capture.session_entry_id });
        onUndone('write');
      }
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {heading(captureText.doneTitle)}
      <div role="status" className="flex items-start gap-3.5">
        <CheckBadge />
        <div className="flex min-w-0 flex-col gap-2 pt-2 leading-normal text-sidebar-foreground">
          <p>
            {librarianText.doneBefore}
            {place.space ? (
              <Link to={`/journal?espace=${place.space.id}`} className={linkClass}>
                {captureText.doneLink(place.space.name)}
              </Link>
            ) : (
              librarianText.journal
            )}
            {librarianText.doneAfter}
          </p>
          {applied.length > 0 && (
            <ul className="flex flex-col gap-1">
              {created.map((proposal) => {
                const entryId = createdEntryId(proposal);
                const title = proposedTitle(proposal, undefined) || common.untitled;
                return (
                  <li key={proposal.id}>
                    {librarianText.created}{' '}
                    {entryId ? (
                      <Link to={`/fiches/${entryId}`} className={linkClass}>
                        {title}
                      </Link>
                    ) : (
                      title
                    )}
                  </li>
                );
              })}
              {changed.map((proposal) => (
                <li key={proposal.id}>
                  {librarianText.changed}{' '}
                  <Link to={`/fiches/${proposal.target_entry_id ?? ''}`} className={linkClass}>
                    {proposal.preview.title || common.untitled}
                  </Link>
                </li>
              ))}
              {linked > 0 && <li>{librarianText.linked(linked)}</li>}
            </ul>
          )}
        </div>
      </div>
      {proposals.isError && (
        <LoadError error={proposals.error} onRetry={() => void proposals.refetch()} />
      )}
      {undo.isError && <Problem>{describeError(undo.error)}</Problem>}
      {unfile.isError && <Problem>{describeError(unfile.error)}</Problem>}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button
          variant="outline"
          // Keeps the focus in the flow.
          autoFocus
          onClick={onClose ?? onAnother}
        >
          {onClose ? captureText.finish : captureText.another}
        </Button>
        <Button
          variant="link"
          // What to undo is known once the proposals are read.
          disabled={busy || !proposals.isSuccess}
          onClick={() => void cancel()}
        >
          {captureText.undo}
        </Button>
      </div>
    </div>
  );
}
