import type { Capture, Space } from '@damdipedia/shared';
import { Check, CloudUpload } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '@/auth/auth-context';
import { FormField, LoadError, Loading, Problem } from '@/components/common';
import { NewSpaceDialog } from '@/components/NewSpaceDialog';
import { Button } from '@/components/ui/button';
import { NativeSelect, Textarea } from '@/components/ui/form-controls';
import {
  useFileCapture,
  useFileWithAi,
  useSaveCapture,
  useSpaces,
  useUnfileCapture,
} from '@/data/queries';
import { repoErrorCode } from '@/data/repo';
import { localDay } from '@/lib/dates';
import { captureText, keptText } from '@/texts/capture';
import { describeError } from '@/texts/errors';
import { EMPTY_DRAFT, useCaptureDraft, type Draft } from './draft';
import { lastSpaceId, rememberSpace } from './last-space';
import { keepCapture, type Filing } from './outbox';
import { AiDoneStep, ReviewStep, ThinkingStep } from './LibrarianSteps';

type Stage =
  | { name: 'write' }
  // Filing by hand.
  | { name: 'where'; capture: Capture }
  | { name: 'done'; capture: Capture; sessionId: string; space: Space }
  // Filing with the AI.
  | { name: 'thinking'; capture: Capture; failed: boolean; error: unknown }
  | { name: 'review'; capture: Capture }
  | { name: 'filed'; capture: Capture }
  // No network: the text is kept in this browser until it comes back.
  | { name: 'kept'; filing: Filing };

/** A capture from "À ranger" with proposals waiting opens on them; any other, on its text. */
function firstStage(capture: Capture | undefined): Stage {
  return capture?.status === 'proposed' ? { name: 'review', capture } : { name: 'write' };
}

export interface CaptureFlowProps {
  /** Renders the title of the current step: a card title, or a dialog title. */
  heading: (title: string) => ReactNode;
  /** Prefix of the ids, unique on the page. */
  idPrefix: string;
  /** A capture from "À ranger": its text to file, or the AI's proposals to review. */
  capture?: Capture;
  /** Once filed, a "Fermer" button calls it instead of offering to tell something else. */
  onClose?: () => void;
  /** The capture in hand, being filed or just filed; null while writing. */
  onCaptureChange?: (id: string | null) => void;
  autoFocus?: boolean;
  showShortcut?: boolean;
}

/**
 * Telling a session and filing it (spec 6.1): the text is saved first, then filed with the AI
 * (the Librarian proposes, the proposals are reviewed) or by hand as a session of a space.
 * Filing can be undone, and the capture then waits in "À ranger".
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
  const [stage, setStage] = useState<Stage>(() => firstStage(capture));
  const librarian = useFileWithAi();
  // After the first step, each step takes the focus as it appears.
  const [moved, setMoved] = useState(false);
  function go(next: Stage) {
    setMoved(true);
    setStage(next);
    onCaptureChange?.('capture' in next ? next.capture.id : null);
  }

  /** Back to the text of a capture that is not filed (any more), to change it. */
  function backToText(told: Capture) {
    setDraft({ text: told.raw_text, captureId: told.id });
    go({ name: 'write' });
  }

  async function fileWithAi(told: Capture) {
    go({ name: 'thinking', capture: told, failed: false, error: null });
    try {
      const result = await librarian.mutateAsync({
        captureId: told.id,
        spaceHint: lastSpaceId(),
      });
      rememberSpace(result.space_id);
      const filed: Capture = {
        ...told,
        mode: 'ai',
        session_entry_id: result.session_id,
        status: result.pending > 0 ? 'proposed' : 'done',
      };
      // What the settings let the AI do alone is done already (spec 8.4): the rest is reviewed.
      if (result.pending > 0) go({ name: 'review', capture: filed });
      else go({ name: 'filed', capture: filed });
    } catch (error) {
      // The capture stays in "À ranger", as typed.
      go({ name: 'thinking', capture: told, failed: true, error });
    }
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
          onSaved={(saved, how) => {
            // From here on, the text lives in its capture.
            setDraft(EMPTY_DRAFT);
            if (how === 'ai') void fileWithAi(saved);
            else go({ name: 'where', capture: saved });
          }}
          onKept={(how) => {
            // From here on, the text waits in this browser for the network.
            setDraft(EMPTY_DRAFT);
            go({ name: 'kept', filing: how });
          }}
        />
      );
    case 'kept':
      return (
        <KeptStep
          heading={heading}
          filing={stage.filing}
          onClose={onClose}
          onAnother={() => go({ name: 'write' })}
        />
      );
    case 'where':
      return (
        <WhereStep
          heading={heading}
          idPrefix={idPrefix}
          capture={stage.capture}
          onBack={() => backToText(stage.capture)}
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
    case 'thinking':
      return (
        <ThinkingStep
          heading={heading}
          capture={stage.capture}
          failed={stage.failed}
          error={stage.error}
          onRetry={() => void fileWithAi(stage.capture)}
          onByHand={() => go({ name: 'where', capture: stage.capture })}
          closeLabel={onClose ? captureText.finish : captureText.another}
          onClose={onClose ?? (() => go({ name: 'write' }))}
        />
      );
    case 'review':
      return (
        <ReviewStep
          heading={heading}
          idPrefix={idPrefix}
          capture={stage.capture}
          onDecided={() => go({ name: 'filed', capture: { ...stage.capture, status: 'done' } })}
          onEditText={() => backToText(stage.capture)}
        />
      );
    case 'filed':
      return (
        <AiDoneStep
          heading={heading}
          capture={stage.capture}
          onClose={onClose}
          onAnother={() => go({ name: 'write' })}
          onUndone={(back) => {
            if (back === 'review')
              go({ name: 'review', capture: { ...stage.capture, status: 'proposed' } });
            else backToText(stage.capture);
          }}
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
  onKept,
}: {
  heading: CaptureFlowProps['heading'];
  idPrefix: string;
  draft: Draft;
  setDraft: (draft: Draft) => void;
  autoFocus: boolean;
  showShortcut: boolean;
  onSaved: (capture: Capture, how: Filing) => void;
  onKept: (how: Filing) => void;
}) {
  const auth = useAuth();
  const save = useSaveCapture();
  const [how, setHow] = useState<Filing>('ai');
  const textId = `${idPrefix}-text`;
  const ready = draft.text.trim() !== '' && !save.isPending;

  /** No network: the text waits in this browser, and goes when the network is back. */
  function keep(filing: Filing): boolean {
    if (auth.status !== 'signed-in') return false;
    try {
      keepCapture(auth.session.user.id, { captureId: draft.captureId, text: draft.text, filing });
    } catch {
      // Storage blocked: the text stays here, and the problem is shown.
      return false;
    }
    onKept(filing);
    return true;
  }

  async function submit(filing: Filing) {
    if (!ready) return;
    setHow(filing);
    if (!navigator.onLine && keep(filing)) return;
    try {
      onSaved(await save.mutateAsync({ id: draft.captureId, text: draft.text }), filing);
    } catch (error) {
      // The network went on the way. Otherwise shown below from the mutation state; the text
      // stays in the draft.
      if (repoErrorCode(error) === 'network') keep(filing);
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit('ai');
      }}
    >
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
            void submit('ai');
          }
        }}
        className="min-h-28 resize-y leading-relaxed"
      />
      {save.isError && <Problem>{describeError(save.error)}</Problem>}
      <div className="flex flex-wrap gap-3">
        {/* The usual way: the AI files, and nothing changes before it is reviewed. */}
        <Button type="submit" disabled={!ready}>
          {save.isPending && how === 'ai' ? captureText.saving : captureText.fileWithAi}
        </Button>
        <Button variant="outline" disabled={!ready} onClick={() => void submit('hand')}>
          {save.isPending && how === 'hand' ? captureText.saving : captureText.fileByHand}
        </Button>
      </div>
    </form>
  );
}

function KeptStep({
  heading,
  filing,
  onClose,
  onAnother,
}: {
  heading: CaptureFlowProps['heading'];
  filing: Filing;
  onClose: (() => void) | undefined;
  onAnother: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      {heading(keptText.title)}
      <div role="status" className="flex items-start gap-3.5">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
        >
          <CloudUpload className="size-[22px]" strokeWidth={2.5} />
        </span>
        <p className="pt-2 leading-normal text-sidebar-foreground">
          {filing === 'ai' ? keptText.withAi : keptText.byHand}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button
          variant="outline"
          // Keeps the focus in the flow.
          autoFocus
          onClick={onClose ?? onAnother}
        >
          {onClose ? captureText.finish : captureText.another}
        </Button>
      </div>
    </div>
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
