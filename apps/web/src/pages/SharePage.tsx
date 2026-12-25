import { youtubePlaylistId, youtubeVideoId } from '@damdipedia/shared';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '@/auth/auth-context';
import { addToCaptureDraft } from '@/capture/draft';
import { readShare } from '@/capture/share';
import { FormField, PageTitle } from '@/components/common';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/form-controls';
import { useSpaces } from '@/data/queries';
import { PlaylistImportDialog } from '@/sources/PlaylistImportDialog';
import { VideoImportDialog } from '@/sources/VideoImportDialog';
import { navText } from '@/texts/app';
import { shareText } from '@/texts/share';

/**
 * Where "Partager" → DamdiPedia from another app lands (step 8, lot 3). A YouTube video or
 * playlist is offered to import into a space; anything else goes to the capture of
 * "Aujourd’hui", ready to be filed.
 */
export function SharePage() {
  const [params] = useSearchParams();
  const auth = useAuth();
  const navigate = useNavigate();
  const shared = readShare(params);
  const userId = auth.status === 'signed-in' ? auth.session.user.id : 'anonymous';
  const videoId = shared.link ? youtubeVideoId(shared.link) : null;
  const playlistId = shared.link && videoId === null ? youtubePlaylistId(shared.link) : null;
  const youtube = videoId !== null || playlistId !== null;

  // Added once, even when React runs the effect twice in development.
  const told = useRef(false);
  function tell() {
    if (told.current) return;
    told.current = true;
    addToCaptureDraft(userId, shared.text);
    void navigate('/', { replace: true });
  }

  const direct = !youtube && shared.text !== '';
  useEffect(() => {
    if (direct) tell();
  });

  if (direct) return null;
  if (!youtube) {
    return (
      <>
        <p className="text-muted-foreground">{shareText.empty}</p>
        <Link to="/" className="font-extrabold text-info underline underline-offset-4">
          {navText.today}
        </Link>
      </>
    );
  }
  return <YoutubeShare link={shared.link ?? ''} playlist={playlistId !== null} onTell={tell} />;
}

function YoutubeShare({
  link,
  playlist,
  onTell,
}: {
  link: string;
  playlist: boolean;
  onTell: () => void;
}) {
  const spaces = useSpaces();
  const active = (spaces.data ?? []).filter((space) => space.archived_at === null);
  const [chosen, setChosen] = useState<string | null>(null);
  const spaceId = chosen ?? active[0]?.id ?? null;
  const [importing, setImporting] = useState(false);

  return (
    <>
      <div className="flex flex-col gap-2">
        <PageTitle>{shareText.youtubeTitle}</PageTitle>
        <p className="text-sm break-all text-muted-foreground">{link}</p>
      </div>
      <p>{playlist ? shareText.playlistIntro : shareText.videoIntro}</p>
      {spaces.isSuccess && active.length === 0 ? (
        <p className="text-muted-foreground">{shareText.noSpace}</p>
      ) : (
        <FormField label={shareText.space} htmlFor="share-space">
          <NativeSelect
            id="share-space"
            value={spaceId ?? ''}
            onChange={(event) => setChosen(event.target.value)}
          >
            {active.map((space) => (
              <option key={space.id} value={space.id}>
                {space.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}
      <div className="flex flex-wrap gap-3">
        <Button disabled={spaceId === null} onClick={() => setImporting(true)}>
          {playlist ? shareText.importPlaylist : shareText.importVideo}
        </Button>
        <Button variant="outline" onClick={onTell}>
          {shareText.tell}
        </Button>
      </div>
      {spaceId !== null &&
        (playlist ? (
          <PlaylistImportDialog
            spaceId={spaceId}
            open={importing}
            onOpenChange={setImporting}
            initialUrl={link}
          />
        ) : (
          <VideoImportDialog
            spaceId={spaceId}
            open={importing}
            onOpenChange={setImporting}
            initialUrl={link}
          />
        ))}
    </>
  );
}
