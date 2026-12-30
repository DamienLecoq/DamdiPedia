import { CAPTURE_FILES_MAX, youtubePlaylistId, youtubeVideoId } from '@damdipedia/shared';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '@/auth/auth-context';
import { addToCaptureDraft, draftFileIds } from '@/capture/draft';
import { prepareFiles } from '@/capture/join-files';
import { readShare } from '@/capture/share';
import { FormField, Loading, PageTitle, Problem } from '@/components/common';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/form-controls';
import { useSpaces } from '@/data/queries';
import { LOST_FILES_PARAM, SHARED_FILES_PARAM, takeSharedFiles } from '@/lib/shared-files';
import { PlaylistImportDialog } from '@/sources/PlaylistImportDialog';
import { VideoImportDialog } from '@/sources/VideoImportDialog';
import { navText } from '@/texts/app';
import { shareText } from '@/texts/share';

function useUserId(): string {
  const auth = useAuth();
  return auth.status === 'signed-in' ? auth.session.user.id : 'anonymous';
}

/**
 * Where "Partager" → DamdiPedia from another app lands (step 8, lot 3). A YouTube video or
 * playlist is offered to import into a space; anything else goes to the capture of
 * "Aujourd’hui", ready to be filed, with the photos and files shared (step 12, lot 2).
 */
export function SharePage() {
  const [params] = useSearchParams();
  const shareId = params.get(SHARED_FILES_PARAM);
  const lost = params.has(LOST_FILES_PARAM);
  if (shareId !== null || lost) {
    return <FilesShare text={readShare(params).text} shareId={shareId} lost={lost} />;
  }
  return <TextShare />;
}

function Nothing() {
  return (
    <>
      <p className="text-muted-foreground">{shareText.empty}</p>
      <TodayLink />
    </>
  );
}

function TodayLink() {
  return (
    <Link to="/" className="font-extrabold text-info underline underline-offset-4">
      {navText.today}
    </Link>
  );
}

/**
 * A share with photos or files: they are joined to the draft like those of "Joindre", the text
 * after the draft's. What could not be joined is said here, before going on.
 */
function FilesShare({
  text,
  shareId,
  lost,
}: {
  text: string;
  shareId: string | null;
  lost: boolean;
}) {
  const userId = useUserId();
  const navigate = useNavigate();
  const [result, setResult] = useState<{ problems: string[]; kept: boolean } | null>(null);
  // Taken once, even when React runs the effect twice in development.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const files = shareId === null ? [] : await takeSharedFiles(shareId);
      const room = CAPTURE_FILES_MAX - draftFileIds(userId).length;
      const { added, problems } = await prepareFiles(userId, files, room);
      if (lost) problems.unshift(shareText.filesLost);
      addToCaptureDraft(userId, text, added);
      const kept = added.length > 0 || text.trim() !== '';
      if (kept && problems.length === 0) void navigate('/', { replace: true });
      else setResult({ problems, kept });
    })();
  }, [lost, navigate, shareId, text, userId]);

  if (result === null) return <Loading />;
  if (result.problems.length === 0) return <Nothing />;
  return (
    <>
      <Problem>{result.problems.join(' ')}</Problem>
      {result.kept && <p>{shareText.restKept}</p>}
      <TodayLink />
    </>
  );
}

function TextShare() {
  const [params] = useSearchParams();
  const userId = useUserId();
  const navigate = useNavigate();
  const shared = readShare(params);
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
  if (!youtube) return <Nothing />;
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
