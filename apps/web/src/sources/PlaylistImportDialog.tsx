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
}: {
  spaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <PlaylistImport spaceId={spaceId} />
      </DialogContent>
    </Dialog>
  );
}

function PlaylistImport({ spaceId }: { spaceId: string }) {
  const [playlist, setPlaylist] = useState<YoutubePlaylist | null>(null);
  const [result, setResult] = useState<PlaylistImport | null>(null);

  if (result) return <ImportDone result={result} />;
  if (playlist)
    return (
      <PlaylistPreview
        spaceId={spaceId}
        playlist={playlist}
        onBack={() => setPlaylist(null)}
        onImported={setResult}
      />
    );
  return <AddressForm onRead={setPlaylist} />;
}

function AddressForm({ onRead }: { onRead: (playlist: YoutubePlaylist) => void }) {
  const read = useReadPlaylist();
  const [url, setUrl] = useState('');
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
  onImported: (result: PlaylistImport) => void;
}) {
  const importPlaylist = useImportPlaylist();
  const count = playlist.videos.length;

  async function submit() {
    try {
      onImported(await importPlaylist.mutateAsync({ spaceId, playlist }));
    } catch {
      // Shown below from the mutation state.
    }
  }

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
          <ol className="flex max-h-60 list-decimal flex-col gap-1 overflow-y-auto rounded-xl border-2 border-border py-3 pr-3 pl-10">
            {playlist.videos.map((video) => (
              <li key={video.video_id} className="break-words">
                {video.title}
              </li>
            ))}
          </ol>
          {playlist.truncated && (
            <p className="text-muted-foreground">{playlistText.truncated(count)}</p>
          )}
          <p className="text-muted-foreground">{playlistText.again}</p>
        </>
      )}
      {importPlaylist.isError && <Problem>{describeError(importPlaylist.error)}</Problem>}
      <DialogFooter>
        <Button variant="ghost" onClick={onBack} disabled={importPlaylist.isPending}>
          {playlistText.otherAddress}
        </Button>
        {count > 0 && (
          <Button onClick={() => void submit()} disabled={importPlaylist.isPending}>
            {importPlaylist.isPending ? playlistText.importing : playlistText.importLessons(count)}
          </Button>
        )}
      </DialogFooter>
    </div>
  );
}

function ImportDone({ result }: { result: PlaylistImport }) {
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
      <DialogFooter>
        <Link to={`/fiches/${result.source_id}`} className={buttonVariants()}>
          {playlistText.open}
        </Link>
      </DialogFooter>
    </div>
  );
}
