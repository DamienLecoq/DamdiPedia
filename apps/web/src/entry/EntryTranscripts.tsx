import { lineAt, moveMoment, youtubeMomentUrl, type SaidMove } from '@damdipedia/shared';
import {
  AudioLines,
  ChevronDown,
  ChevronRight,
  LoaderCircle,
  MonitorPlay,
  Plus,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { LoadError, Loading, Problem } from '@/components/common';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { useDeleteTranscript, useTranscriptLines, useTranscripts } from '@/data/queries';
import type { Transcript } from '@/data/repo';
import { cn } from '@/lib/utils';
import { describeError } from '@/texts/errors';
import { transcriptsText } from '@/texts/transcripts';
import type { RecordingPicker } from './recording-picker';
import {
  dropTranscription,
  useTranscription,
  useTranscriptionJobs,
  type TranscriptionJob,
} from './transcription';

/**
 * The transcripts of an entry's recorded courses (spec 8.8): where each one is, what it says with
 * its times, deleted after a confirmation. `focus`: the moment a search result or the source of an
 * exercise points to; without its transcript, or with one that is gone, it is in the only one left.
 * `videoIds`: the YouTube videos the entry holds; those not transcribed yet are offered.
 */
export function EntryTranscripts({
  entryId,
  picker,
  focus,
  videoIds = [],
  videoTitle = null,
}: {
  entryId: string;
  picker: RecordingPicker;
  focus?: { transcriptId: string | null; at: number | null };
  videoIds?: readonly string[];
  /** The entry's title, said in the offer when it holds one video. */
  videoTitle?: string | null;
}) {
  const transcripts = useTranscripts(entryId);
  const list = transcripts.data ?? [];
  const focused =
    focus &&
    (list.find((transcript) => transcript.id === focus.transcriptId) ??
      (list.length === 1 ? list[0] : undefined));
  const { jobs, moves, notices } = useTranscriptionJobs(entryId);
  const transcription = useTranscription();
  const remove = useDeleteTranscript();
  const [removing, setRemoving] = useState<Transcript | null>(null);
  const [starting, setStarting] = useState(false);
  const offered = transcripts.isSuccess
    ? videoIds.filter((id) => !list.some((transcript) => transcript.source_ref === id))
    : [];

  if (transcripts.isError) {
    return <LoadError error={transcripts.error} onRetry={() => void transcripts.refetch()} />;
  }
  if (list.length === 0 && notices.length === 0 && offered.length === 0) return null;

  async function transcribeVideos() {
    setStarting(true);
    try {
      await transcription.startVideos(offered.map((videoId) => ({ entryId, videoId })));
    } finally {
      setStarting(false);
    }
  }
  const going = list.flatMap((transcript) => {
    const job = jobs.get(transcript.id);
    return job?.status === 'running' || job?.status === 'waiting' ? [job] : [];
  });

  return (
    <section
      aria-labelledby="entry-transcripts"
      className="flex flex-col gap-3 rounded-2xl border-2 border-border bg-card px-6 py-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="entry-transcripts" className="font-extrabold text-sidebar-foreground">
          {transcriptsText.section(list.length)}
        </h2>
        <Button variant="ghost" onClick={picker.pick}>
          <Plus aria-hidden="true" className="size-5" />
          {transcriptsText.add}
        </Button>
      </div>
      {offered.length > 0 && (
        <div className="flex flex-col items-start gap-2 rounded-xl bg-secondary px-4 py-3">
          <p className="flex items-start gap-2">
            <MonitorPlay
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0 text-muted-foreground"
            />
            {transcriptsText.videoOffer(offered.length === 1 ? videoTitle : null)}
          </p>
          <Button variant="outline" disabled={starting} onClick={() => void transcribeVideos()}>
            {starting && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
            {starting
              ? transcriptsText.videoStarting
              : offered.length === 1
                ? transcriptsText.transcribeVideo
                : transcriptsText.transcribeVideos(offered.length)}
          </Button>
        </div>
      )}
      {going.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {going.every((job) => job.again)
            ? transcriptsText.againWarning
            : transcriptsText.leaveWarning}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {list.map((transcript) => (
          <TranscriptRow
            key={transcript.id}
            transcript={transcript}
            job={jobs.get(transcript.id)}
            moves={moves.get(transcript.id)}
            focusAt={transcript === focused ? focus?.at : undefined}
            onRetry={() => transcription.retry(transcript.id)}
            onResume={() =>
              transcript.source_kind === 'youtube'
                ? void transcription.resume(transcript)
                : picker.pickAgain(transcript)
            }
            onAgain={() => transcription.again(transcript)}
            onRemove={() => {
              remove.reset();
              setRemoving(transcript);
            }}
          />
        ))}
      </ul>
      {notices.map((notice) => (
        <div key={notice.key} className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <Problem>{notice.text}</Problem>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label={transcriptsText.dismiss}
            onClick={() => transcription.dismiss(notice.key)}
          >
            <X aria-hidden="true" className="size-5" />
          </Button>
        </div>
      ))}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={transcriptsText.removeTitle(removing?.name ?? '')}
        body={transcriptsText.removeBody(removing?.source_kind === 'youtube')}
        confirmLabel={transcriptsText.removeConfirm}
        busy={remove.isPending}
        problem={remove.isError ? describeError(remove.error) : undefined}
        onConfirm={() => {
          if (!removing) return;
          dropTranscription(removing.id);
          remove.mutate(removing, { onSuccess: () => setRemoving(null) });
        }}
      />
    </section>
  );
}

function TranscriptRow({
  transcript,
  job,
  moves,
  focusAt: askedAt,
  onRetry,
  onResume,
  onAgain,
  onRemove,
}: {
  transcript: Transcript;
  job: TranscriptionJob | undefined;
  /** Made again in this tab: where its lines went. */
  moves: SaidMove[] | undefined;
  /** The moment a search result points to (null: the transcript itself); undefined otherwise. */
  focusAt: number | null | undefined;
  onRetry: () => void;
  onResume: () => void;
  /** A YouTube video only: watch it again, for times closer to what is said. */
  onAgain: () => void;
  onRemove: () => void;
}) {
  // Made again under the eyes of the person, it still shows the sentence they came for.
  const [asked, setAsked] = useState({ at: askedAt, moves });
  if (asked.at !== askedAt) setAsked({ at: askedAt, moves });
  const focusAt =
    typeof askedAt === 'number' && moves && moves !== asked.moves
      ? moveMoment(moves, askedAt)
      : askedAt;
  const focused = focusAt !== undefined;
  // Opened by a search result, until it is folded or unfolded by hand.
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? focused;
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!focused) return;
    if (focusAt !== null) return; // The moment itself is shown once the lines are read.
    const show = () => row.current?.scrollIntoView?.({ block: 'center' });
    show();
    const timer = window.setTimeout(show, 700);
    return () => window.clearTimeout(timer);
  }, [focused, focusAt]);

  const Icon =
    transcript.source_kind === 'audio'
      ? AudioLines
      : transcript.source_kind === 'youtube'
        ? MonitorPlay
        : Video;
  const details = [
    transcriptsText.duration(transcript.duration_s),
    transcript.language ? transcriptsText.language(transcript.language) : '',
  ].filter(Boolean);
  const readable = transcript.done_s > 0;
  const inexact =
    transcript.source_kind === 'youtube' &&
    transcript.status === 'done' &&
    !transcript.exact_times &&
    !job;

  return (
    <li
      ref={row}
      className={cn('flex flex-col gap-2 rounded-xl', focused && 'ring-2 ring-primary')}
    >
      <div className="flex flex-wrap items-center gap-x-2">
        <button
          type="button"
          disabled={!readable}
          aria-expanded={readable ? open : undefined}
          title={readable ? transcriptsText.show(transcript.name) : undefined}
          onClick={() => setToggled(!open)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 text-left enabled:hover:bg-secondary"
        >
          {readable ? (
            open ? (
              <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
            )
          ) : null}
          <Icon aria-hidden="true" className="size-6 shrink-0 text-muted-foreground" />
          <span className="flex min-w-0 flex-col">
            <span className="font-bold break-words">{transcript.name}</span>
            <span className="text-sm text-muted-foreground">{details.join(' · ')}</span>
          </span>
        </button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={transcriptsText.remove(transcript.name)}
          onClick={onRemove}
        >
          <Trash2 aria-hidden="true" className="size-5" />
        </Button>
      </div>
      <TranscriptState transcript={transcript} job={job} onRetry={onRetry} onResume={onResume} />
      {open && inexact && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 text-sm text-muted-foreground">
          <p>{transcriptsText.inexact}</p>
          <Button variant="outline" size="sm" onClick={onAgain}>
            {transcriptsText.again}
          </Button>
        </div>
      )}
      {open && readable && (
        <TranscriptLines
          transcriptId={transcript.id}
          videoId={transcript.source_kind === 'youtube' ? transcript.source_ref : null}
          askedAt={askedAt ?? null}
          focusAt={focusAt ?? null}
        />
      )}
    </li>
  );
}

function TranscriptState({
  transcript,
  job,
  onRetry,
  onResume,
}: {
  transcript: Transcript;
  job: TranscriptionJob | undefined;
  onRetry: () => void;
  onResume: () => void;
}) {
  if (job?.status === 'running' || job?.status === 'waiting') {
    return (
      <p role="status" className="flex items-center gap-2 px-2 text-sm text-muted-foreground">
        <LoaderCircle aria-hidden="true" className="size-4 shrink-0 animate-spin" />
        {job.status === 'waiting'
          ? transcriptsText.waiting
          : transcriptsText.running(job.done, job.total)}
      </p>
    );
  }
  if (job?.status === 'failed') {
    return (
      <Problem onRetry={onRetry}>
        {transcriptsText.failed(job.done, job.total)} {job.problem}{' '}
        {job.again ? transcriptsText.againKept : transcriptsText.kept}
      </Problem>
    );
  }
  if (transcript.status === 'pending') {
    return (
      <div className="flex flex-col items-start gap-2 rounded-xl bg-secondary px-4 py-3 text-sm">
        <p>
          {transcriptsText.stoppedAt(transcript.done_s, transcript.duration_s)}{' '}
          {transcript.source_kind === 'youtube'
            ? transcriptsText.resumeVideoHint
            : transcriptsText.resumeHint}
        </p>
        <Button variant="outline" size="sm" onClick={onResume}>
          {transcriptsText.resume}
        </Button>
      </div>
    );
  }
  return null;
}

/** In the middle of its list, the page staying where it is: the person may be reading elsewhere. */
function centerInList(line: HTMLElement) {
  const list = line.parentElement;
  if (!list) return;
  const below = line.getBoundingClientRect().top - list.getBoundingClientRect().top;
  list.scrollTop += below - (list.clientHeight - line.clientHeight) / 2;
}

function TranscriptLines({
  transcriptId,
  videoId,
  askedAt,
  focusAt,
}: {
  transcriptId: string;
  /** A YouTube video's id: each time opens the video there. */
  videoId: string | null;
  /** The moment someone came for, and where it is now: elsewhere once the transcript is made again. */
  askedAt: number | null;
  focusAt: number | null;
}) {
  const lines = useTranscriptLines(transcriptId, true);
  const list = lines.data ?? [];
  // Before the first line: that one.
  const focusIndex =
    focusAt === null || list.length === 0 ? -1 : Math.max(lineAt(list, focusAt), 0);
  const focusLine = useRef<HTMLLIElement>(null);
  const shown = focusIndex >= 0;
  useEffect(() => {
    if (!shown) return;
    const show = () => focusLine.current?.scrollIntoView?.({ block: 'center' });
    show();
    const timer = window.setTimeout(show, 700);
    return () => window.clearTimeout(timer);
  }, [shown, askedAt]);
  useEffect(() => {
    if (focusLine.current) centerInList(focusLine.current);
  }, [focusAt]);

  if (lines.isError) return <LoadError error={lines.error} onRetry={() => void lines.refetch()} />;
  if (lines.isPending) return <Loading text={transcriptsText.loading} className="px-2 text-sm" />;
  if (list.length === 0) {
    return <p className="px-2 text-sm text-muted-foreground">{transcriptsText.empty}</p>;
  }
  return (
    <ol className="flex max-h-[28rem] flex-col gap-1 overflow-y-auto rounded-xl bg-secondary/50 px-3 py-2">
      {list.map((line, index) => (
        <li
          key={`${line.start_s}-${index}`}
          ref={index === focusIndex ? focusLine : undefined}
          className={cn(
            'flex gap-3 rounded-lg px-2 py-1',
            index === focusIndex && 'bg-primary/15 ring-2 ring-primary',
          )}
        >
          {videoId ? (
            <a
              href={youtubeMomentUrl(videoId, line.start_s)}
              target="_blank"
              rel="noreferrer noopener"
              title={transcriptsText.openAt(line.start_s)}
              className="w-16 shrink-0 font-mono text-sm text-info tabular-nums hover:underline"
            >
              {transcriptsText.at(line.start_s)}
            </a>
          ) : (
            <span className="w-16 shrink-0 font-mono text-sm text-muted-foreground tabular-nums">
              {transcriptsText.at(line.start_s)}
            </span>
          )}
          <span className="flex min-w-0 flex-col items-start break-words">
            {line.text}
            {videoId && index === focusIndex && (
              <a
                href={youtubeMomentUrl(videoId, line.start_s)}
                target="_blank"
                rel="noreferrer noopener"
                className="flex min-h-11 items-center gap-2 font-bold text-info underline underline-offset-4"
              >
                <MonitorPlay aria-hidden="true" className="size-5 shrink-0" />
                {transcriptsText.openAt(line.start_s)}
              </a>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
