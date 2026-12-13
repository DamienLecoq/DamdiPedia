import type { Capture, Space } from '@damdipedia/shared';
import { Check } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { FormField, LoadError, Loading, Problem } from '@/components/common';
import { NewSpaceDialog } from '@/components/NewSpaceDialog';
import { Button } from '@/components/ui/button';
import { NativeSelect, Textarea } from '@/components/ui/form-controls';
import { useFileCapture, useSaveCapture, useSpaces, useUnfileCapture } from '@/data/queries';
import { localDay } from '@/lib/dates';
import { captureText } from '@/texts/capture';
import { describeError } from '@/texts/errors';
import { EMPTY_DRAFT, useCaptureDraft, type Draft } from './draft';

type Stage =
  | { name: 'write' }
  | { name: 'where'; capture: Capture }
  | { name: 'done'; capture: Capture; sessionId: string; space: Space };

const LAST_SPACE_KEY = 'damdipedia:capture-space';

function lastSpaceId(): string | null {
  try {
    return localStorage.getItem(LAST_SPACE_KEY);
  } catch {
    return null;
  }
}

function rememberSpace(id: string): void {
  try {
    localStorage.setItem(LAST_SPACE_KEY, id);
  } catch {
    // Storage blocked: the first space is offered next time.
  }
}

export interface CaptureFlowProps {
  /** Renders the title of the current step: a card title, or a dialog title. */
  heading: (title: string) => ReactNode;
  /** Prefix of the ids, unique on the page. */
  idPrefix: string;
  /** A capture from "À ranger": the flow starts at "where to file it". */
  capture?: Capture;
  /** Once filed, a "Fermer" button calls it instead of offering to tell something else. */
  onClose?: () => void;
  /** The capture in hand, being filed or just filed; null while writing. */
  onCaptureChange?: (id: string | null) => void;
  autoFocus?: boolean;
  showShortcut?: boolean;
}

/**
 * Telling a session and filing it (spec 6.1): the text is saved first, then filed by hand as a
 * session of a space. Filing can be undone, and the capture then waits in "À ranger".
 */
export function CaptureFlow({
  heading,
  idPrefix,
  capture,
  onClose,
  onCaptureChange,
  autoFocus = false,
  showShortcut = false,
}: CaptureFlowProps) {
  const [draft, setDraft] = useCaptureDraft(
    !capture,
    capture ? { text: capture.raw_text, captureId: capture.id } : EMPTY_DRAFT,
  );
  const [stage, setStage] = useState<Stage>(
    capture ? { name: 'where', capture } : { name: 'write' },
  );
  // After the first step, each step takes the focus as it appears.
  const [moved, setMoved] = useState(false);
  function go(next: Stage) {
    setMoved(true);
    setStage(next);
    onCaptureChange?.(next.name === 'write' ? null : next.capture.id);
  }

  switch (stage.name) {
    case 'write':
      return (
        <WriteStep
          heading={heading}
          idPrefix={idPrefix}
          draft={draft}
          setDraft={setDraft}
          autoFocus={autoFocus || moved}
          showShortcut={showShortcut}
          onSaved={(saved) => {
            // From here on, the text lives in its capture.
            setDraft(EMPTY_DRAFT);
            go({ name: 'where', capture: saved });
          }}
        />
      );
    case 'where':
      return (
        <WhereStep
          heading={heading}
          idPrefix={idPrefix}
          capture={stage.capture}
          onBack={() => {
            setDraft({ text: stage.capture.raw_text, captureId: stage.capture.id });
            go({ name: 'write' });
          }}
          onFiled={(sessionId, space) =>
            go({ name: 'done', capture: stage.capture, sessionId, space })
          }
        />
      );
    case 'done':
      return (
        <DoneStep
          heading={heading}
          stage={stage}
          onClose={onClose}
          onAnother={() => go({ name: 'write' })}
          onUndone={() =>
            go({
              name: 'where',
              capture: { ...stage.capture, status: 'new', session_entry_id: null },
            })
          }
        />
      );
  }
}

function WriteStep({
  heading,
  idPrefix,
  draft,
  setDraft,
  autoFocus,
  showShortcut,
  onSaved,
}: {
  heading: CaptureFlowProps['heading'];
  idPrefix: string;
  draft: Draft;
  setDraft: (draft: Draft) => void;
  autoFocus: boolean;
  showShortcut: boolean;
  onSaved: (capture: Capture) => void;
}) {
  const save = useSaveCapture();
  const textId = `${idPrefix}-text`;
  const ready = draft.text.trim() !== '' && !save.isPending;

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!ready) return;
    try {
      onSaved(await save.mutateAsync({ id: draft.captureId, text: draft.text }));
    } catch {
      // Shown below from the mutation state; the text stays in the draft.
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
      <div className="flex items-center justify-between gap-4">
        {heading(captureText.title)}
        {showShortcut && (
          <span className="hidden shrink-0 md:inline" title={captureText.shortcutHint}>
            <kbd
              aria-hidden="true"
              className="rounded-md border border-border-strong px-1.5 font-sans text-xs font-extrabold text-muted-foreground"
            >
              {captureText.shortcut}
            </kbd>
            <span className="sr-only">{captureText.shortcutHint}</span>
          </span>
        )}
      </div>
      <label htmlFor={textId} className="sr-only">
        {captureText.label}
      </label>
      <Textarea
        id={textId}
        rows={3}
        // The one thing to do on this screen.
        autoFocus={autoFocus}
        placeholder={captureText.placeholder}
        value={draft.text}
        onChange={(event) => setDraft({ ...draft, text: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            void submit();
          }
        }}
        className="min-h-28 resize-y leading-relaxed"
      />
      {save.isError && <Problem>{describeError(save.error)}</Problem>}
      <Button type="submit" className="self-start" disabled={!ready}>
        {save.isPending ? captureText.saving : captureText.file}
      </Button>
    </form>
  );
}

function WhereStep({
  heading,
  idPrefix,
  capture,
  onBack,
  onFiled,
}: {
  heading: CaptureFlowProps['heading'];
  idPrefix: string;
  capture: Capture;
  onBack: () => void;
  onFiled: (sessionId: string, space: Space) => void;
}) {
  const spaces = useSpaces();
  const file = useFileCapture();
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const active = (spaces.data ?? []).filter((space) => space.archived_at === null);
  const remembered = lastSpaceId();
  const chosen =
    active.find((space) => space.id === spaceId) ??
    active.find((space) => space.id === remembered) ??
    active[0];
  const selectId = `${idPrefix}-space`;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!chosen) return;
    try {
      const sessionId = await file.mutateAsync({
        id: capture.id,
        input: { spaceId: chosen.id, date: localDay() },
      });
      rememberSpace(chosen.id);
      onFiled(sessionId, chosen);
    } catch {
      // Shown below from the mutation state.
    }
  }

  let body: ReactNode;
  if (spaces.isPending) body = <Loading />;
  else if (spaces.isError)
    body = <LoadError error={spaces.error} onRetry={() => void spaces.refetch()} />;
  else if (!chosen) body = <p className="text-muted-foreground">{captureText.noSpace}</p>;
  else
    body = (
      <FormField label={captureText.space} htmlFor={selectId}>
        <NativeSelect
          id={selectId}
          // The next thing to choose.
          autoFocus
          value={chosen.id}
          onChange={(event) => setSpaceId(event.target.value)}
          className="sm:max-w-80"
        >
          {active.map((space) => (
            <option key={space.id} value={space.id}>
              {space.name}
            </option>
          ))}
        </NativeSelect>
      </FormField>
    );

  return (
    <>
      <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
        {heading(captureText.whereTitle)}
        <blockquote className="line-clamp-3 border-l-4 border-border-strong pl-4 whitespace-pre-line text-muted-foreground">
          {capture.raw_text.trim()}
        </blockquote>
        {body}
        {file.isError && <Problem>{describeError(file.error)}</Problem>}
        <div className="flex flex-wrap gap-3">
          {chosen && (
            <Button type="submit" disabled={file.isPending}>
              {file.isPending ? captureText.saving : captureText.save}
            </Button>
          )}
          {!chosen && spaces.isSuccess && (
            <Button onClick={() => setCreating(true)}>{captureText.createSpace}</Button>
          )}
          <Button variant="outline" onClick={onBack}>
            {captureText.back}
          </Button>
        </div>
      </form>
      {/* Outside the form: a submit in the dialog must not reach this form. */}
      <NewSpaceDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(space) => setSpaceId(space.id)}
      />
    </>
  );
}

function DoneStep({
  heading,
  stage,
  onClose,
  onAnother,
  onUndone,
}: {
  heading: CaptureFlowProps['heading'];
  stage: Extract<Stage, { name: 'done' }>;
  onClose: (() => void) | undefined;
  onAnother: () => void;
  onUndone: () => void;
}) {
  const unfile = useUnfileCapture();

  async function undo() {
    try {
      await unfile.mutateAsync({ id: stage.capture.id, sessionId: stage.sessionId });
      onUndone();
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {heading(captureText.doneTitle)}
      <div role="status" className="flex items-start gap-3.5">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
        >
          <Check className="size-[22px]" strokeWidth={3} />
        </span>
        <p className="pt-2 leading-normal text-sidebar-foreground">
          {captureText.doneBefore}
          <Link
            to={`/journal?espace=${stage.space.id}`}
            className="font-extrabold text-info underline underline-offset-4 hover:text-[#b8d8ff]"
          >
            {captureText.doneLink(stage.space.name)}
          </Link>
          {captureText.doneAfter}
        </p>
      </div>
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
        <Button variant="link" disabled={unfile.isPending} onClick={() => void undo()}>
          {captureText.undo}
        </Button>
      </div>
    </div>
  );
}
