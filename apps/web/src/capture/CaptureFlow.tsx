import {
  ACCEPTED_FILE_EXTENSIONS,
  addedFileType,
  CAPTURE_FILES_MAX,
  MAX_FILE_BYTES,
  type Capture,
  type NewCaptureFile,
  type Space,
} from '@damdipedia/shared';
import { Check, CloudUpload, Paperclip } from 'lucide-react';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '@/auth/auth-context';
import { FormField, LoadError, Loading, Problem } from '@/components/common';
import { NewSpaceDialog } from '@/components/NewSpaceDialog';
import { Button } from '@/components/ui/button';
import { NativeSelect, Textarea } from '@/components/ui/form-controls';
import {
  useCaptureFiles,
  useFileCapture,
  useFileWithAi,
  useSaveCapture,
  useSpaces,
  useUnfileCapture,
} from '@/data/queries';
import { repoErrorCode } from '@/data/repo';
import { localDay } from '@/lib/dates';
import { dropFileContent, keepFileContent, useFileContentUrls } from '@/lib/kept-files';
import { shrinkPhoto } from '@/lib/photos';
import { captureFilesText, captureText, keptText } from '@/texts/capture';
import { describeError } from '@/texts/errors';
import { FileStrip, Told } from './CaptureFiles';
import { draftOf, EMPTY_DRAFT, useCaptureDraft, type Draft, type SetDraft } from './draft';
import { lastSpaceId, rememberSpace } from './last-space';
import { keepCapture, type Filing } from './outbox';
import { useShownCaptureFiles, type ShownFile } from './shown-files';
import { AiDoneStep, ReviewStep, ThinkingStep } from './LibrarianSteps';

/** What the picker offers: the camera or the gallery on a phone, and the files the app takes. */
const JOINED_FILES = ['image/*', ...ACCEPTED_FILE_EXTENSIONS].join(',');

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
  const [draft, setDraft] = useCaptureDraft(!capture, capture ? draftOf(capture) : EMPTY_DRAFT);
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
    setDraft(draftOf(told));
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
            // From here on, the text and the files live in their capture.
            setDraft(EMPTY_DRAFT);
            if (how === 'ai') void fileWithAi(saved);
            else go({ name: 'where', capture: saved });
          }}
          onKept={(how) => {
            // From here on, the text and the files wait on this device for the network.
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
  setDraft: SetDraft;
  autoFocus: boolean;
  showShortcut: boolean;
  onSaved: (capture: Capture, how: Filing) => void;
  onKept: (how: Filing) => void;
}) {
  const auth = useAuth();
  const userId = auth.status === 'signed-in' ? auth.session.user.id : 'anonymous';
  const save = useSaveCapture();
  const [how, setHow] = useState<Filing>('ai');
  const [joining, setJoining] = useState(false);
  const [refused, setRefused] = useState<string[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const textId = `${idPrefix}-text`;

  // The files of the capture already saved (back to its text), then those joined here.
  const joined = new Set(draft.files.map((file) => file.id));
  const saved = useCaptureFiles(draft.captureId ? [draft.captureId] : []);
  const savedFiles = useShownCaptureFiles(
    (saved.data ?? []).filter((file) => !joined.has(file.id)),
  );
  const contents = useFileContentUrls(
    draft.files.filter((file) => file.kind === 'image').map((file) => file.id),
  );
  const files: ShownFile[] = [
    ...savedFiles,
    ...draft.files.map((file) => ({ ...file, url: contents.get(file.id), removable: true })),
  ];
  const room = CAPTURE_FILES_MAX - files.length;
  // A capture tells something: a text, or at least one photo or file.
  const told = draft.text.trim() !== '' || files.length > 0;
  const ready = told && !save.isPending && !joining;

  /** Joins the files chosen: photos made lighter, kept on this device until they are sent. */
  async function join(chosen: File[]) {
    if (chosen.length === 0) return;
    setJoining(true);
    const added: NewCaptureFile[] = [];
    const problems: string[] = [];
    for (const file of chosen) {
      if (added.length >= room) {
        problems.push(captureFilesText.tooMany(CAPTURE_FILES_MAX));
        break;
      }
      // A photo from a phone may come without a known extension: its type says it.
      const picture = file.type.startsWith('image/');
      const type = addedFileType(file.name);
      const content = type?.kind === 'image' || (!type && picture) ? await shrinkPhoto(file) : file;
      const kept = addedFileType(content.name);
      if (!kept) {
        problems.push(captureFilesText.notTaken(file.name));
        continue;
      }
      if (content.size > MAX_FILE_BYTES) {
        problems.push(captureFilesText.tooBig(file.name));
        continue;
      }
      const id = crypto.randomUUID();
      await keepFileContent(userId, id, content);
      added.push({
        id,
        name: content.name,
        mime: kept.contentType,
        size_bytes: content.size,
        kind: kept.kind,
      });
    }
    setDraft((current) => ({ ...current, files: [...current.files, ...added] }));
    setRefused(problems);
    setJoining(false);
  }

  function remove(id: string) {
    setRefused([]);
    setDraft((current) => ({ ...current, files: current.files.filter((file) => file.id !== id) }));
    void dropFileContent(id);
  }

  /** No network: the text and its files wait on this device, and go when the network is back. */
  function keep(filing: Filing, newId: string): boolean {
    if (auth.status !== 'signed-in') return false;
    try {
      keepCapture(auth.session.user.id, {
        key: newId,
        captureId: draft.captureId,
        text: draft.text,
        filing,
        files: draft.files,
      });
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
    // The id of the capture this draft creates: sent again, a single capture with its files.
    const newId = draft.newId ?? crypto.randomUUID();
    if (draft.newId === null) setDraft((current) => ({ ...current, newId }));
    if (!navigator.onLine && keep(filing, newId)) return;
    try {
      onSaved(
        await save.mutateAsync({
          id: draft.captureId,
          text: draft.text,
          newId,
          files: draft.files,
        }),
        filing,
      );
    } catch (error) {
      // The network went on the way. Otherwise shown below from the mutation state; the text
      // and the files stay in the draft.
      if (repoErrorCode(error) === 'network') keep(filing, newId);
      // Saved perhaps, a file not sent: tried again, that capture is changed, not made twice.
      else
        setDraft((current) => ({ ...current, captureId: current.captureId ?? newId, newId: null }));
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
      <FileStrip files={files} onRemove={remove} disabled={save.isPending} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          accept={JOINED_FILES}
          aria-label={captureFilesText.joinInput}
          onChange={(event) => {
            const chosen = [...(event.target.files ?? [])];
            // The same file can be chosen again later.
            event.target.value = '';
            void join(chosen);
          }}
        />
        <Button
          variant="ghost"
          size="sm"
          title={captureFilesText.joinHint}
          disabled={room <= 0 || joining || save.isPending}
          onClick={() => picker.current?.click()}
        >
          <Paperclip aria-hidden="true" className="size-5" />
          {joining ? captureFilesText.preparing : captureFilesText.join}
        </Button>
        {files.length > 0 && (
          <span className="text-[13px] text-muted-foreground">
            {captureFilesText.max(CAPTURE_FILES_MAX)}
          </span>
        )}
      </div>
      {refused.length > 0 && <Problem>{refused.join(' ')}</Problem>}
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
        <Told capture={capture} />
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
