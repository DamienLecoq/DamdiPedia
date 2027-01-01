import {
  actionAppliesTo,
  actionEntryTitle,
  answerToDoc,
  canFillFromWeb,
  mentionedIds,
  readFieldSources,
  readFieldValue,
  readGoal,
  readSkillLevel,
  resultTypeFor,
  youtubeVideosIn,
  rewriteBlocker,
  SKILL_FIELD_KEYS,
  type SkillLevel,
  withFieldValue,
  yearOfGoal,
  type AiAction,
  type EntryType,
  type FieldValue,
  type Space,
} from '@damdipedia/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  Dumbbell,
  FileDown,
  Globe,
  History,
  Link2,
  Paperclip,
  Pencil,
  Route,
  Sparkles,
  Trash2,
  Video,
  WandSparkles,
  Zap,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { Card, LoadError, Loading, Problem, TypeIcon } from '@/components/common';
import { GOALS_HASH } from '@/calendar/year-goals';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyCard } from '@/components/EmptyCard';
import { MoreMenu } from '@/components/MoreMenu';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import {
  queryKeys,
  useActions,
  useAiSettings,
  useCreateFromAction,
  useEntry,
  useEntryAi,
  useEntryFiles,
  useEntryProposals,
  useMemoryAsk,
  useRestoreEntry,
  useTranscripts,
  useSpaces,
  useTrashEntry,
  useTypeSpaces,
  useTypes,
  type EntryAiKind,
  type MemoryAnswer,
} from '@/data/queries';
import { ActionRun } from '@/actions/ActionRun';
import { actionsText } from '@/texts/actions';
import { TRASH_DAYS, type EntryDetail } from '@/data/repo';
import { EntryAiPanel, type EntryAiState } from '@/entry/EntryAi';
import { DropFrame, EntryFiles } from '@/entry/EntryFiles';
import { useFileDrop, useFileUploads } from '@/entry/file-uploads';
import { EntryLinks } from '@/entry/EntryLinks';
import { EntrySessions } from '@/entry/EntrySessions';
import { EntryTranscripts } from '@/entry/EntryTranscripts';
import { useRecordingPicker } from '@/entry/recording-picker';
import { EntrySpaces } from '@/entry/EntrySpaces';
import { FieldInput } from '@/entry/FieldInput';
import { LinkEntryDialog } from '@/entry/LinkEntryDialog';
import type { EntryPageState } from '@/entry/NewEntryDialog';
import { openedWithKeptEdit } from '@/entry/kept-edits';
import { mergeStoredFields, useAutosave, type SaveStatus } from '@/entry/useAutosave';
import { useTranscription } from '@/entry/transcription';
import { VersionsDialog } from '@/entry/VersionsDialog';
import { useEntryNotebookExport } from '@/export/entry-notebook';
import { EntryNotebookNotice } from '@/export/EntryNotebookNotice';
import { formatOnDay, localDay } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { useLeave } from '@/lib/way-back';
import { SkillDetails } from '@/skills/SkillDetails';
import { SourcePathDialog } from '@/sources/SourcePathDialog';
import { useServices } from '@/services';
import { entriesText, entryAiText, historyText, keptEditsText, linksText } from '@/texts/entries';
import { describeError } from '@/texts/errors';
import { filesText } from '@/texts/files';
import { notebookText } from '@/texts/notebook';
import { sourcePathText } from '@/texts/source-path';
import { trainingText } from '@/texts/training';
import { TrainingDialog, type TrainingTarget } from '@/training/StartTraining';
import { transcriptsText } from '@/texts/transcripts';

const ContentEditor = lazy(() => import('@/editor/ContentEditor'));

export function EntryPage() {
  const { entryId = '' } = useParams();
  const entry = useEntry(entryId);
  const types = useTypes();
  const spaces = useSpaces();

  if (entry.isPending || types.isPending || spaces.isPending) return <Loading />;
  if (entry.isError) return <LoadError error={entry.error} onRetry={() => void entry.refetch()} />;
  if (types.isError) return <LoadError error={types.error} onRetry={() => void types.refetch()} />;
  if (spaces.isError)
    return <LoadError error={spaces.error} onRetry={() => void spaces.refetch()} />;
  const detail = entry.data;
  if (!detail) return <EmptyCard>{entriesText.notFound}</EmptyCard>;
  if (detail.deleted_at !== null) return <TrashedEntry entry={detail} />;

  const type = types.data.find((candidate) => candidate.id === detail.type_id);
  // Keyed by entry: the screen keeps its own copy of the text while it is being edited.
  return (
    <EntryEditor
      key={detail.id}
      entry={detail}
      type={type}
      types={types.data}
      spaces={spaces.data}
    />
  );
}

/** An entry in the trash stays readable by its address: it says so, and comes back in a click. */
function TrashedEntry({ entry }: { entry: EntryDetail }) {
  const restore = useRestoreEntry();
  const deletedAt = entry.deleted_at ?? entry.updated_at;
  const purge = new Date(Date.parse(deletedAt) + TRASH_DAYS * 86_400_000).toISOString();
  return (
    <EmptyCard>
      <div className="flex flex-col gap-4">
        <p className="text-lg font-extrabold break-words text-foreground">
          {entry.title || entriesText.untitled}
        </p>
        <p>
          {entriesText.inTrash}{' '}
          {entriesText.inTrashSince(formatOnDay(deletedAt), formatOnDay(purge))}
        </p>
        {restore.isError && <Problem>{describeError(restore.error)}</Problem>}
        <div className="flex flex-wrap items-center gap-4">
          <Button disabled={restore.isPending} onClick={() => restore.mutate(entry.id)}>
            {entriesText.restore}
          </Button>
          <Link to="/corbeille" className="font-bold text-info underline underline-offset-4">
            {entriesText.openTrash}
          </Link>
        </div>
      </div>
    </EmptyCard>
  );
}

function SaveIndicator({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
  if (status === 'failed') {
    return (
      <span role="status" className="flex items-center gap-2 text-sm font-bold text-destructive">
        {entriesText.saveFailed}
        <Button variant="link" className="h-auto text-sm" onClick={onRetry}>
          {entriesText.saveNow}
        </Button>
      </span>
    );
  }
  const text =
    status === 'pending' || status === 'saving'
      ? entriesText.saving
      : status === 'saved'
        ? entriesText.saved
        : status === 'kept'
          ? keptEditsText.saved
          : '';
  return (
    <span role="status" className="text-sm font-bold text-muted-foreground">
      {text}
    </span>
  );
}

/** How long « ✨ Étoffer » stays offered after a change is saved. */
const ENRICH_OFFER_MS = 20_000;

function EntryEditor({
  entry,
  type,
  types,
  spaces,
}: {
  entry: EntryDetail;
  type: EntryType | undefined;
  types: EntryType[];
  spaces: Space[];
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const leave = useLeave();
  const queryClient = useQueryClient();
  const { repo } = useServices();
  const trash = useTrashEntry();
  const entryAi = useEntryAi();
  const settings = useAiSettings();
  const actions = useActions();
  const memory = useMemoryAsk();
  const [action, setAction] = useState<AiAction | null>(null);
  const typeSpaces = useTypeSpaces();
  const createFromAction = useCreateFromAction();
  const waiting = useEntryProposals(entry.id);
  const { status, queue, flush, rebase, userId } = useAutosave(entry.id);
  const notebook = useEntryNotebookExport(flush);
  // Changes made here without a network and not sent yet (step 13) show as they were left.
  const [opened] = useState(() => openedWithKeptEdit(userId, entry));
  const [title, setTitle] = useState(opened.title);
  const [fields, setFields] = useState<Record<string, unknown>>(opened.fields);
  // The fields as the base last gave them. A change there that this page did not make (an
  // automation of the type, spec 8.11) shows at once, and what is being typed stays.
  const storedFields = useRef(entry.fields);
  useEffect(() => {
    const base = storedFields.current;
    if (base === entry.fields) return;
    storedFields.current = entry.fields;
    setFields((current) => mergeStoredFields(current, base, entry.fields));
    rebase(base, entry.fields);
  }, [entry.fields, rebase]);
  // The editor opens on this content; a new version remounts it (after the AI changed the text).
  const [content, setContent] = useState<{ doc: unknown; version: number }>({
    doc: opened.content,
    version: 0,
  });
  const [doc, setDoc] = useState<unknown>(opened.content);
  const [confirmingTrash, setConfirmingTrash] = useState(false);
  const [linking, setLinking] = useState(false);
  const [linksOpen, setLinksOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pathOpen, setPathOpen] = useState(false);
  const [trainingOpen, setTrainingOpen] = useState(false);
  const files = useEntryFiles(entry.id);
  const [ai, setAi] = useState<EntryAiState>({ name: 'idle' });
  const [offerEnrich, setOfferEnrich] = useState(false);
  const offerTimer = useRef<number | undefined>(undefined);
  const focusTitle = (location.state as EntryPageState | null)?.focusTitle === true;
  const transcripts = useTranscripts(entry.id);
  const transcription = useTranscription();
  const recordings = useRecordingPicker(entry.id);
  const uploads = useFileUploads(entry.id, (chosen) => void transcription.start(entry.id, chosen));
  const dragging = useFileDrop((dropped) => void uploads.upload(dropped));
  // A search result found in a file points to it, and to the page.
  const [params] = useSearchParams();
  const focusedFile = params.get('fichier');
  const focusedPage = Number(params.get('page'));
  const fileFocus = focusedFile
    ? {
        fileId: focusedFile,
        page: Number.isInteger(focusedPage) && focusedPage > 0 ? focusedPage : null,
      }
    : undefined;
  // A moment of a recording: its transcript, and when. The source of an older exercise only says
  // when.
  const focusedTranscript = params.get('transcription');
  const focusedTime = params.get('t');
  const focusedAt = focusedTime === null ? NaN : Number(focusedTime);
  const transcriptFocus =
    focusedTranscript !== null || focusedTime !== null
      ? {
          transcriptId: focusedTranscript,
          at: Number.isFinite(focusedAt) && focusedAt >= 0 ? focusedAt : null,
        }
      : undefined;

  useEffect(() => () => window.clearTimeout(offerTimer.current), []);

  // A goal may be in no space: it is found again with those of its year, in the calendar.
  const isGoal = type?.system_kind === 'goal';
  const goalYear = isGoal ? yearOfGoal(readGoal(fields)) : null;
  // A skill shows its things to know and its level instead of the fields that hold them.
  const isSkill = type?.system_kind === 'skill';
  const shownFields = (type?.fields ?? []).filter(
    (def) => !isSkill || !SKILL_FIELD_KEYS.includes(def.key),
  );

  // Public values (a price, an average length) are looked up by Claude, through the connector:
  // the empty ones, or all of them to bring them up to date.
  const sources = readFieldSources(fields);
  const webFields = shownFields.filter(canFillFromWeb);
  const webEmpty = webFields.filter((def) => readFieldValue(def, fields[def.key]) === undefined);
  const webAsk =
    type && webFields.length > 0
      ? `https://claude.ai/new?q=${encodeURIComponent(
          entriesText.fillFromWebPrompt(
            title.trim() || entriesText.untitled,
            type.name,
            (webEmpty.length > 0 ? webEmpty : webFields).map((def) => def.label),
            entry.id,
          ),
        )}`
      : null;

  // The custom actions offered here (spec 8.11): of its type, of one of its spaces, or on any entry.
  const applicable = (actions.data ?? []).filter((one) =>
    actionAppliesTo(one, { type_id: entry.type_id, space_ids: entry.space_ids }),
  );
  const runAction = (one: AiAction, mode = one.knowledge) => {
    setAction(one);
    createFromAction.reset();
    memory.ask(one.instruction, mode, {
      entry_id: entry.id,
      output: one.output,
      action_name: one.name,
    });
  };
  // An action that creates an entry: of the action's type, else of this one or of its space.
  const resultTypeId =
    action?.output === 'new_entry'
      ? resultTypeFor(
          action,
          { type_id: entry.type_id, space_ids: entry.space_ids },
          types.map((one) => ({
            id: one.id,
            system_kind: one.system_kind,
            space_ids: (typeSpaces.data ?? [])
              .filter((link) => link.type_id === one.id)
              .map((link) => link.space_id),
          })),
        )
      : null;
  function createEntryFromAction(one: AiAction, answer: string, sources: MemoryAnswer['sources']) {
    if (resultTypeId === null) return;
    createFromAction.mutate(
      {
        sourceId: entry.id,
        typeId: resultTypeId,
        spaceIds: entry.space_ids,
        title: actionEntryTitle(one.name, title.trim() || entriesText.untitled),
        content: answerToDoc(answer, (ref) => {
          const source = sources[ref];
          return source?.kind === 'entry' ? { id: source.entry_id, label: source.title } : null;
        }),
      },
      {
        onSuccess: (id) => {
          memory.reset();
          setAction(null);
          void navigate(`/fiches/${id}`);
        },
      },
    );
  }

  // Changes an action applied at once (as the settings allow) show in the editor.
  const appliedByAction = memory.state?.proposals?.applied ?? 0;
  useEffect(() => {
    if (appliedByAction > 0) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per run that applied changes
  }, [memory.state?.proposals]);

  // A path of skills is built from a playlist, or from the files read (lot added to step 4).
  const isSource = type?.system_kind === 'source';
  const isPlaylist = isSource && fields.source_kind === 'playlist';
  const readable = files.data?.some((file) => file.extract_status === 'done') ?? false;
  const transcribed = transcripts.data?.some((transcript) => transcript.done_s > 0) ?? false;
  const pathOffered = !isSkill && (isPlaylist || readable || transcribed);

  // « S'entraîner » (spec 6.6) on a skill, or on an entry that teaches something: not on a session,
  // a goal or a training.
  const trainingSpace = entry.space_ids[0];
  const trainingTarget: TrainingTarget | null =
    type === undefined || trainingSpace === undefined
      ? null
      : isSkill
        ? { kind: 'skill', id: entry.id, title, level: readSkillLevel(fields) }
        : type.system_kind === null || type.system_kind === 'source'
          ? { kind: 'entry', id: entry.id, title }
          : null;

  // Sessions and the other system types are not completed by the AI.
  const enrichable = type !== undefined && type.system_kind === null;
  const enrichOffered = enrichable && !(settings.data?.ai.enrich_off.includes(type.id) ?? false);
  const rewritable = rewriteBlocker(doc) === null;
  const mentioned = useMemo(() => mentionedIds(doc), [doc]);
  // The entries its link fields point to, with the field's label.
  const fieldLinks = useMemo(() => {
    const links = new Map<string, string>();
    for (const def of type?.fields ?? []) {
      const value = readFieldValue(def, fields[def.key]);
      if (def.kind === 'entry_ref' && typeof value === 'string') links.set(value, def.label);
    }
    return links;
  }, [type, fields]);

  // The YouTube videos it holds: their transcript is offered (lot added to step 4).
  const videoIds = useMemo(
    () =>
      youtubeVideosIn(
        (type?.fields ?? []).map((def) => readFieldValue(def, fields[def.key])),
        doc,
      ),
    [type, fields, doc],
  );

  // What the AI proposed and still waits opens again (spec 6.5): nothing is lost on leaving.
  const resumed = waiting.data?.length ? waiting.data : null;
  let shown = ai;
  if (ai.name === 'idle' && resumed) {
    const kind: EntryAiKind = resumed[0]?.op === 'rewrite_entry' ? 'rewrite' : 'enrich';
    const ids = resumed
      .filter((proposal) => (proposal.op === 'rewrite_entry') === (kind === 'rewrite'))
      .map((proposal) => proposal.id);
    shown = { name: 'review', kind, ids };
  }

  /** A change by hand: what the AI just did is settled, and Étoffer is offered for a while. */
  function edited() {
    if (ai.name === 'done' || ai.name === 'nothing' || ai.name === 'failed') {
      setAi({ name: 'idle' });
    }
    window.clearTimeout(offerTimer.current);
    setOfferEnrich(true);
    offerTimer.current = window.setTimeout(() => setOfferEnrich(false), ENRICH_OFFER_MS);
  }

  /** Reads the entry again after the AI changed it, and shows it as it is now. */
  async function reload() {
    await flush();
    const fresh = await queryClient.fetchQuery({
      queryKey: queryKeys.entry(entry.id),
      queryFn: () => repo.getEntry(entry.id),
      staleTime: 0,
    });
    if (!fresh) return;
    setTitle(fresh.title);
    setFields(fresh.fields);
    setDoc(fresh.content);
    setContent((current) => ({ doc: fresh.content, version: current.version + 1 }));
  }

  async function runAi(kind: EntryAiKind) {
    window.clearTimeout(offerTimer.current);
    setOfferEnrich(false);
    setAi({ name: 'working', kind });
    try {
      // The AI reads the entry as it is now.
      await flush();
      const result = await entryAi.mutateAsync({ kind, entryId: entry.id });
      if (result.applied > 0) await reload();
      if (result.pending > 0) setAi({ name: 'review', kind, ids: result.ids });
      else if (result.applied > 0) setAi({ name: 'done', kind, ids: result.ids });
      else setAi({ name: 'nothing', kind, clean: result.already_clean === true });
    } catch (error) {
      setAi({ name: 'failed', kind, error });
    }
  }

  function changeField(key: string, value: FieldValue | undefined) {
    const next = withFieldValue(fields, key, value);
    setFields(next);
    queue({ fields: next });
    edited();
  }

  function chooseLevel(level: SkillLevel) {
    const next = { ...fields, level, level_set_at: localDay() };
    setFields(next);
    queue({ fields: next });
    edited();
  }

  async function moveToTrash() {
    try {
      await flush();
      await trash.mutateAsync(entry.id);
      setConfirmingTrash(false);
      const firstSpace = entry.space_ids[0];
      const year = goalYear === null ? '/' : `/calendrier?annee=${goalYear}${GOALS_HASH}`;
      leave(firstSpace ? `/espaces/${firstSpace}` : year);
    } catch {
      // Shown in the dialog from the mutation state.
    }
  }

  return (
    <>
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <EntrySpaces
            entryId={entry.id}
            spaceIds={entry.space_ids}
            spaces={spaces}
            goal={isGoal ? { year: goalYear } : undefined}
          />
        </div>
        <MoreMenu>
          {enrichable && (
            <DropdownMenuItem
              disabled={ai.name === 'working'}
              onSelect={() => void runAi('enrich')}
            >
              <Sparkles aria-hidden="true" />
              {entryAiText.enrich}
            </DropdownMenuItem>
          )}
          {rewritable && (
            <DropdownMenuItem
              disabled={ai.name === 'working'}
              onSelect={() => void runAi('rewrite')}
            >
              <WandSparkles aria-hidden="true" />
              {entryAiText.rewrite}
            </DropdownMenuItem>
          )}
          {webAsk && (
            <DropdownMenuItem asChild>
              <a href={webAsk} target="_blank" rel="noreferrer" title={entriesText.fillFromWebHint}>
                <Globe aria-hidden="true" />
                {entriesText.fillFromWeb}
              </a>
            </DropdownMenuItem>
          )}
          {applicable.map((one) => (
            <DropdownMenuItem
              key={one.id}
              disabled={memory.state?.status === 'asking'}
              onSelect={() => runAction(one)}
            >
              <Zap aria-hidden="true" />
              {one.name}
            </DropdownMenuItem>
          ))}
          {pathOffered && (
            <DropdownMenuItem onSelect={() => setPathOpen(true)}>
              <Route aria-hidden="true" />
              {sourcePathText.menu}
            </DropdownMenuItem>
          )}
          {trainingTarget && (
            <DropdownMenuItem onSelect={() => setTrainingOpen(true)}>
              <Dumbbell aria-hidden="true" />
              {trainingText.start}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => setLinking(true)}>
            <Link2 aria-hidden="true" />
            {linksText.add}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={uploads.pick}>
            <Paperclip aria-hidden="true" />
            {filesText.add}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={recordings.pick}>
            <Video aria-hidden="true" />
            {transcriptsText.menu}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={notebook.state.step === 'running'}
            onSelect={() => void notebook.run(entry.id, title)}
          >
            <FileDown aria-hidden="true" />
            {notebookText.menu}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setHistoryOpen(true)}>
            <History aria-hidden="true" />
            {historyText.menu}
          </DropdownMenuItem>
          {type && (
            <DropdownMenuItem asChild>
              <Link to={`/reglages/types/${type.id}`}>
                <Pencil aria-hidden="true" />
                {entriesText.editType(type.name)}
              </Link>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onSelect={() => {
              trash.reset();
              setConfirmingTrash(true);
            }}
          >
            <Trash2 aria-hidden="true" />
            {entriesText.trash}
          </DropdownMenuItem>
        </MoreMenu>
      </div>
      <EntryNotebookNotice
        state={notebook.state}
        onRetry={() => void notebook.run(entry.id, title)}
        onDismiss={notebook.dismiss}
      />

      <div className="flex flex-col gap-3">
        <textarea
          aria-label={entriesText.title}
          // Focused right after "Nouvelle fiche", to type the title at once.
          autoFocus={focusTitle}
          rows={1}
          maxLength={300}
          placeholder={entriesText.untitled}
          value={title}
          onChange={(event) => {
            const next = event.target.value.replace(/\n/g, ' ');
            setTitle(next);
            queue({ title: next });
            edited();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault();
          }}
          className="field-sizing-content w-full resize-none bg-transparent text-[34px] leading-tight font-extrabold tracking-[-0.3px] outline-none placeholder:text-[#4b5866]"
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {type && (
            <span className="inline-flex items-center gap-2 text-[15px] font-extrabold text-sidebar-foreground">
              <TypeIcon icon={type.icon} className="size-[18px] text-muted-foreground" />
              {type.name}
            </span>
          )}
          <SaveIndicator status={status} onRetry={() => void flush()} />
          {isSource && pathOffered && (
            // On a Source, the path is what it is there for: offered in sight.
            <Button
              variant="outline"
              size="sm"
              className="h-9 rounded-full px-3"
              onClick={() => setPathOpen(true)}
            >
              <Route aria-hidden="true" />
              {sourcePathText.menu}
            </Button>
          )}
          {enrichOffered && offerEnrich && status === 'saved' && shown.name === 'idle' && (
            <Button
              variant="outline"
              size="sm"
              className="h-9 rounded-full px-3"
              title={entryAiText.enrichPillHint}
              onClick={() => void runAi('enrich')}
            >
              {entryAiText.enrichPill}
            </Button>
          )}
        </div>
      </div>

      {action && memory.state && (
        <ActionRun
          name={action.name}
          state={memory.state}
          {...(action.output === 'new_entry'
            ? {
                create: {
                  summary:
                    resultTypeId === null
                      ? null
                      : actionsText.willCreate(
                          types.find((one) => one.id === resultTypeId)?.name ?? '',
                        ),
                  pending: createFromAction.isPending,
                  error: createFromAction.isError ? createFromAction.error : null,
                  onCreate: () => {
                    const state = memory.state;
                    if (state?.answer) createEntryFromAction(action, state.answer, state.sources);
                  },
                },
              }
            : {})}
          onWiden={() => runAction(action, 'base_general')}
          onRetry={() => runAction(action, memory.state?.mode ?? action.knowledge)}
          onClose={() => {
            memory.reset();
            setAction(null);
          }}
        />
      )}

      <EntryAiPanel
        state={shown}
        setState={setAi}
        onRun={(kind) => void runAi(kind)}
        reload={reload}
      />

      {shownFields.length > 0 && (
        // Remounted when the AI changed the entry: the inputs show the values as they are now.
        <Card key={content.version} labelledBy="entry-fields">
          <h2 id="entry-fields" className="sr-only">
            {entriesText.fields}
          </h2>
          {shownFields.map((def) => (
            <FieldInput
              key={def.key}
              def={def}
              raw={fields[def.key]}
              entryId={entry.id}
              source={sources[def.key]}
              onChange={(value) => changeField(def.key, value)}
            />
          ))}
        </Card>
      )}

      {isSkill && <SkillDetails skillId={entry.id} fields={fields} onChooseLevel={chooseLevel} />}
      {type?.system_kind === 'training' && (
        <Link
          to={`/entrainements/${entry.id}`}
          className={cn(buttonVariants({ variant: 'outline' }), 'self-start')}
        >
          {fields.status === 'done' ? trainingText.openTraining : trainingText.resume}
        </Link>
      )}

      <Suspense fallback={<Loading />}>
        <ContentEditor
          key={content.version}
          entryId={entry.id}
          initialContent={content.doc}
          onChange={(next, text) => {
            setDoc(next);
            queue({ content: next, content_text: text });
            edited();
          }}
        />
      </Suspense>

      <EntryFiles entryId={entry.id} uploads={uploads} focus={fileFocus} />
      {uploads.picker}
      <EntryTranscripts
        entryId={entry.id}
        picker={recordings}
        focus={transcriptFocus}
        videoIds={videoIds}
        videoTitle={title.trim() || null}
      />
      {recordings.input}
      {dragging && <DropFrame />}

      <EntrySessions
        entryId={entry.id}
        types={types}
        mentioned={mentioned}
        fieldLinks={fieldLinks}
      />
      <EntryLinks
        entryId={entry.id}
        types={types}
        mentioned={mentioned}
        fieldLinks={fieldLinks}
        open={linksOpen}
        onOpenChange={setLinksOpen}
        onAdd={() => setLinking(true)}
      />
      <LinkEntryDialog
        entry={{ id: entry.id, title }}
        types={types}
        open={linking}
        onOpenChange={setLinking}
        onLinked={() => {
          setLinking(false);
          setLinksOpen(true);
        }}
      />

      {trainingTarget && trainingSpace && (
        <TrainingDialog
          open={trainingOpen}
          onOpenChange={setTrainingOpen}
          target={trainingTarget}
          spaceId={trainingSpace}
        />
      )}

      {pathOffered && (
        <SourcePathDialog
          sourceId={entry.id}
          spaceIds={entry.space_ids}
          spaces={spaces}
          open={pathOpen}
          onOpenChange={setPathOpen}
        />
      )}

      <VersionsDialog
        entryId={entry.id}
        type={type}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        prepare={flush}
        onRestored={async () => {
          setAi({ name: 'idle' });
          await reload();
        }}
      />

      {entry.raw_text && (
        // A session filed by the AI, or a rewritten entry, keeps the text as it was written
        // (spec 6.1 and P6).
        <details className="rounded-2xl border-2 border-border bg-card px-6 py-4">
          <summary className="cursor-pointer font-extrabold text-sidebar-foreground">
            {entriesText.rawText}
          </summary>
          <p className="mt-3 whitespace-pre-line text-muted-foreground">{entry.raw_text.trim()}</p>
        </details>
      )}

      <ConfirmDialog
        open={confirmingTrash}
        onOpenChange={setConfirmingTrash}
        title={entriesText.trashConfirmTitle}
        body={entriesText.trashConfirmBody}
        confirmLabel={entriesText.trashConfirm}
        busy={trash.isPending}
        problem={trash.isError ? describeError(trash.error) : undefined}
        onConfirm={() => void moveToTrash()}
      />
    </>
  );
}
