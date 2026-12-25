import { youtubePlaylistId, type PlaylistImport, type YoutubePlaylist } from '@damdipedia/shared';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { FormField, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useImportPlaylist, useReadPlaylist } from '@/data/queries';
import { useTranscription, type VideoStart } from '@/entry/transcription';
import { ApiError } from '@/lib/api';
import { describeError } from '@/texts/errors';
import { playlistText } from '@/texts/playlist';

/**
 * « Importer une playlist YouTube » (spec 8.8): its address, what the Worker read (title, channel,
 * videos), then the import into the space. Each opening starts afresh.
 */
export function PlaylistImportDialog({
  spaceId,
  open,
  onOpenChange,
  initialUrl = '',
}: {
  spaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The address already known: a link shared from another app. */
  initialUrl?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <PlaylistImport spaceId={spaceId} initialUrl={initialUrl} />
      </DialogContent>
    </Dialog>
  );
}

interface Imported {
  result: PlaylistImport;
  /** The transcriptions started, when videos were checked. */
  videos: VideoStart | null;
}

function PlaylistImport({ spaceId, initialUrl }: { spaceId: string; initialUrl: string }) {
  const [playlist, setPlaylist] = useState<YoutubePlaylist | null>(null);
  const [result, setResult] = useState<Imported | null>(null);

  if (result) return <ImportDone imported={result} />;
  if (playlist)
    return (
      <PlaylistPreview
        spaceId={spaceId}
        playlist={playlist}
        onBack={() => setPlaylist(null)}
        onImported={setResult}
      />
    );
  return <AddressForm initialUrl={initialUrl} onRead={setPlaylist} />;
}

function AddressForm({
  initialUrl,
  onRead,
}: {
  initialUrl: string;
  onRead: (playlist: YoutubePlaylist) => void;
}) {
  const read = useReadPlaylist();
  const [url, setUrl] = useState(initialUrl);
  const [bad, setBad] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (youtubePlaylistId(url) === null) {
      setBad(true);
      return;
    }
    setBad(false);
    try {
      onRead(await read.mutateAsync(url.trim()));
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{playlistText.title}</DialogTitle>
        <DialogDescription>{playlistText.intro}</DialogDescription>
      </DialogHeader>
      <FormField
        label={playlistText.address}
        htmlFor="playlist-url"
        hint={playlistText.addressHint}
        problem={bad ? playlistText.badAddress : undefined}
      >
        <Input
          id="playlist-url"
          autoFocus
          required
          maxLength={500}
          inputMode="url"
          placeholder={playlistText.addressPlaceholder}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
      </FormField>
      {read.isError && (
        <Problem>
          {read.error instanceof ApiError ? read.error.message : describeError(read.error)}
        </Problem>
      )}
      <DialogFooter>
        <Button type="submit" disabled={read.isPending || url.trim() === ''}>
          {read.isPending ? playlistText.reading : playlistText.read}
        </Button>
      </DialogFooter>
    </form>
  );
}

function PlaylistPreview({
  spaceId,
  playlist,
  onBack,
  onImported,
}: {
  spaceId: string;
  playlist: YoutubePlaylist;
  onBack: () => void;
  onImported: (imported: Imported) => void;
}) {
  const importPlaylist = useImportPlaylist();
  const transcription = useTranscription();
  const count = playlist.videos.length;
  // The videos to transcribe: none at first; all at once, or one by one.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [starting, setStarting] = useState(false);
  const allChosen = count > 0 && chosen.size === count;

  function toggle(videoId: string, on: boolean) {
    const next = new Set(chosen);
    if (on) next.add(videoId);
    else next.delete(videoId);
    setChosen(next);
  }

  async function submit() {
    let result: PlaylistImport;
    try {
      result = await importPlaylist.mutateAsync({ spaceId, playlist });
    } catch {
      return; // Shown below from the mutation state.
    }
    let videos: VideoStart | null = null;
    if (chosen.size > 0) {
      setStarting(true);
      videos = await transcription.startVideos(
        result.lessons
          .filter((lesson) => chosen.has(lesson.video_id))
          .map((lesson) => ({ entryId: lesson.entry_id, videoId: lesson.video_id })),
      );
      setStarting(false);
    }
    onImported({ result, videos });
  }
  const busy = importPlaylist.isPending || starting;

  return (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle className="break-words">{playlist.title}</DialogTitle>
        <DialogDescription>
          {[playlist.channel && playlistText.by(playlist.channel), playlistText.videos(count)]
            .filter(Boolean)
            .join(' · ')}
        </DialogDescription>
      </DialogHeader>
      {count === 0 ? (
        <p>{playlistText.empty}</p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-extrabold text-sidebar-foreground">
                {playlistText.transcribeTitle}
              </h3>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() =>
                  setChosen(
                    allChosen ? new Set() : new Set(playlist.videos.map((video) => video.video_id)),
                  )
                }
              >
                {allChosen ? playlistText.uncheckAll : playlistText.checkAll}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">{playlistText.transcribeHint}</p>
          </div>
          <ol className="flex max-h-60 flex-col gap-1 overflow-y-auto rounded-xl border-2 border-border p-2">
            {playlist.videos.map((video, index) => (
              <li key={video.video_id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 py-1 hover:bg-secondary">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-primary"
                    aria-label={playlistText.transcribe(video.title)}
                    disabled={busy}
                    checked={chosen.has(video.video_id)}
                    onChange={(event) => toggle(video.video_id, event.target.checked)}
                  />
                  <span className="w-6 shrink-0 text-right text-sm text-muted-foreground tabular-nums">
                    {index + 1}.
                  </span>
                  <span className="min-w-0 break-words">{video.title}</span>
                </label>
              </li>
            ))}
          </ol>
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {playlistText.chosen(chosen.size)}
          </p>
          {playlist.truncated && (
            <p className="text-muted-foreground">{playlistText.truncated(count)}</p>
          )}
          <p className="text-muted-foreground">{playlistText.again}</p>
        </>
      )}
      {importPlaylist.isError && <Problem>{describeError(importPlaylist.error)}</Problem>}
      <DialogFooter>
        <Button variant="ghost" onClick={onBack} disabled={busy}>
          {playlistText.otherAddress}
        </Button>
        {count > 0 && (
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? playlistText.importing : playlistText.importLessons(count)}
          </Button>
        )}
      </DialogFooter>
    </div>
  );
}

function ImportDone({ imported: { result, videos } }: { imported: Imported }) {
  return (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{playlistText.done}</DialogTitle>
        <DialogDescription>
          {[playlistText.added(result.added), playlistText.kept(result.kept)]
            .filter(Boolean)
            .join(' ')}
        </DialogDescription>
      </DialogHeader>
      <p className="text-muted-foreground">{playlistText.where}</p>
      {videos && (videos.started > 0 || videos.done > 0) && (
        <p>
          {[
            videos.started > 0 ? playlistText.transcribing(videos.started) : '',
            playlistText.transcribed(videos.done),
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      )}
      {videos?.problems.map((problem, index) => (
        <Problem key={index}>{problem}</Problem>
      ))}
      <DialogFooter>
        <Link to={`/fiches/${result.source_id}`} className={buttonVariants()}>
          {playlistText.open}
        </Link>
      </DialogFooter>
    </div>
  );
}
