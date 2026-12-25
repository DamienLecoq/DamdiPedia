import { formatDuration, youtubeVideoId, type YoutubeVideo } from '@damdipedia/shared';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { FormField, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { useImportVideo, useReadVideo } from '@/data/queries';
import { useTranscription } from '@/entry/transcription';
import { ApiError } from '@/lib/api';
import { describeError } from '@/texts/errors';
import { videoImportText } from '@/texts/playlist';
import { transcriptsText } from '@/texts/transcripts';

/**
 * « Importer une vidéo YouTube » (lot added to step 4): its address, what the Worker read (title,
 * length, description), then a « Leçon vidéo » of the space, transcribed if wanted. The lesson opens
 * once imported. Each opening starts afresh.
 */
export function VideoImportDialog({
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
        <VideoImport spaceId={spaceId} initialUrl={initialUrl} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function VideoImport({
  spaceId,
  initialUrl,
  onDone,
}: {
  spaceId: string;
  initialUrl: string;
  onDone: () => void;
}) {
  const [video, setVideo] = useState<YoutubeVideo | null>(null);
  if (video) {
    return (
      <VideoPreview spaceId={spaceId} video={video} onBack={() => setVideo(null)} onDone={onDone} />
    );
  }
  return <AddressForm initialUrl={initialUrl} onRead={setVideo} />;
}

function AddressForm({
  initialUrl,
  onRead,
}: {
  initialUrl: string;
  onRead: (video: YoutubeVideo) => void;
}) {
  const read = useReadVideo();
  const [url, setUrl] = useState(initialUrl);
  const [bad, setBad] = useState(false);
  const [missing, setMissing] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const id = youtubeVideoId(url);
    setMissing(false);
    if (id === null) {
      setBad(true);
      return;
    }
    setBad(false);
    try {
      const [video] = await read.mutateAsync(id);
      if (video) onRead(video);
      else setMissing(true);
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{videoImportText.title}</DialogTitle>
        <DialogDescription>{videoImportText.intro}</DialogDescription>
      </DialogHeader>
      <FormField
        label={videoImportText.address}
        htmlFor="video-url"
        hint={videoImportText.addressHint}
        problem={bad ? videoImportText.badAddress : undefined}
      >
        <Input
          id="video-url"
          autoFocus
          required
          maxLength={500}
          inputMode="url"
          placeholder={videoImportText.addressPlaceholder}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
      </FormField>
      {missing && <Problem>{videoImportText.notFound}</Problem>}
      {read.isError && (
        <Problem>
          {read.error instanceof ApiError ? read.error.message : describeError(read.error)}
        </Problem>
      )}
      <DialogFooter>
        <Button type="submit" disabled={read.isPending || url.trim() === ''}>
          {read.isPending ? videoImportText.reading : videoImportText.read}
        </Button>
      </DialogFooter>
    </form>
  );
}

function VideoPreview({
  spaceId,
  video,
  onBack,
  onDone,
}: {
  spaceId: string;
  video: YoutubeVideo;
  onBack: () => void;
  onDone: () => void;
}) {
  const importVideo = useImportVideo();
  const transcription = useTranscription();
  const navigate = useNavigate();
  // Asked for at the import of one video: checked, unless the AI cannot watch it.
  const [transcribe, setTranscribe] = useState(video.blocker === null);
  const [starting, setStarting] = useState(false);
  const busy = importVideo.isPending || starting;

  async function submit() {
    let entryId: string;
    try {
      entryId = (
        await importVideo.mutateAsync({
          spaceId,
          video: {
            video_id: video.video_id,
            title: video.title,
            description: video.description,
          },
        })
      ).entry_id;
    } catch {
      return; // Shown below from the mutation state.
    }
    if (transcribe) {
      setStarting(true);
      // What goes wrong is shown on the lesson's entry.
      await transcription.startVideos([{ entryId, videoId: video.video_id }]);
    }
    onDone();
    void navigate(`/fiches/${entryId}`);
  }

  return (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle className="break-words">{video.title}</DialogTitle>
        <DialogDescription>
          {videoImportText.length(formatDuration(video.duration_s / 60))}
        </DialogDescription>
      </DialogHeader>
      {video.description && (
        <p className="line-clamp-4 whitespace-pre-line text-muted-foreground">
          {video.description}
        </p>
      )}
      <div className="flex flex-col gap-2">
        <label className="flex min-h-11 items-center gap-3 rounded-xl px-2 hover:bg-secondary">
          <Checkbox
            checked={transcribe}
            disabled={busy || video.blocker !== null}
            onChange={(event) => setTranscribe(event.target.checked)}
          />
          <span className="font-bold">{videoImportText.transcribe}</span>
        </label>
        <p className="text-sm text-muted-foreground">
          {video.blocker === null
            ? videoImportText.transcribeHint
            : transcriptsText.videoBlocked(video.title, video.blocker)}
        </p>
      </div>
      {importVideo.isError && <Problem>{describeError(importVideo.error)}</Problem>}
      <DialogFooter>
        <Button variant="ghost" onClick={onBack} disabled={busy}>
          {videoImportText.otherAddress}
        </Button>
        <Button onClick={() => void submit()} disabled={busy}>
          {busy ? videoImportText.importing : videoImportText.importLesson}
        </Button>
      </DialogFooter>
    </div>
  );
}
