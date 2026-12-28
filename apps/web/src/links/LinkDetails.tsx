import {
  githubRepoRef,
  PREVIEW_MAX_AGE_MS,
  youtubeThumbnail,
  youtubeVideoId,
  type LinkPreview,
  type PreviewKind,
} from '@damdipedia/shared';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Star } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useGithubAccount, useLinkPreviews, useSaveLinkPreview } from '@/data/queries';
import { ApiError } from '@/lib/api';
import { formatOnDay } from '@/lib/dates';
import { useSettled } from '@/lib/useSettled';
import { useServices } from '@/services';
import { linkDetailsText } from '@/texts/links';
import { fetchGithubPreview, fetchYoutubePreview, LinkFetchError } from './fetch';

/** What was read, and whether GitHub refused the user's token on the way (step 10). */
interface Fetched {
  preview: LinkPreview;
  tokenRejected: boolean;
}

/**
 * What YouTube or GitHub says about a link of a field (spec 8.8): kept in the base, read again
 * from YouTube or GitHub when missing, older than a week, or on demand. With a GitHub token (step
 * 10), the Worker reads repos, private ones too; a repo not found before the token was given is
 * read again.
 */
function useLinkDetails(kind: PreviewKind, ref: string) {
  const { api } = useServices();
  const stored = useLinkPreviews(kind, [ref]);
  const account = useGithubAccount();
  const save = useSaveLinkPreview();
  const [asked, setAsked] = useState(0);
  // Read once, when the link is shown: what was kept is old or not from then on.
  const [shownAt] = useState(() => Date.now());
  const kept = stored.data?.find((preview) => preview.ref === ref) ?? null;
  const github = kind === 'github_repo' ? (account.data ?? null) : null;
  const old =
    kept !== null &&
    (shownAt - Date.parse(kept.fetched_at) > PREVIEW_MAX_AGE_MS ||
      // Kept before the AI read repos: the README and the tree are missing.
      (kept.kind === 'github_repo' && kept.data.status === 'ok' && kept.data.tree === undefined) ||
      // Not found before the token was given: it may be private.
      (github !== null &&
        kept.data.status === 'not_found' &&
        Date.parse(kept.fetched_at) < Date.parse(github.updated_at)));
  const settled = stored.isSuccess && (kind === 'youtube' || !account.isPending);
  const needed = settled && (kept === null || old || asked > 0);

  async function readRepo(): Promise<Fetched> {
    if (github === null) {
      const data = await fetchGithubPreview(ref);
      return {
        preview: await save.mutateAsync({ kind: 'github_repo', ref, data }),
        tokenRejected: false,
      };
    }
    try {
      const data = await api.githubRepo(ref);
      return {
        preview: await save.mutateAsync({ kind: 'github_repo', ref, data }),
        tokenRejected: false,
      };
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.code === 'rate_limited') throw new LinkFetchError('limited', error.message);
      if (error.code !== 'github_token_rejected') {
        throw new LinkFetchError('unavailable', error.message);
      }
      // What was kept stays: read without the token, a private repo would look gone.
      if (kept) return { preview: kept, tokenRejected: true };
      const data = await fetchGithubPreview(ref);
      return {
        preview: await save.mutateAsync({ kind: 'github_repo', ref, data }),
        tokenRejected: true,
      };
    }
  }

  const fresh = useQuery({
    queryKey: ['link-fetch', kind, ref, asked],
    queryFn: async (): Promise<Fetched> =>
      kind === 'youtube'
        ? {
            preview: await save.mutateAsync({ kind, ref, data: await fetchYoutubePreview(ref) }),
            tokenRejected: false,
          }
        : readRepo(),
    enabled: needed,
    staleTime: Infinity,
    retry: false,
  });
  return {
    preview: fresh.data?.preview ?? kept,
    loading: stored.isPending || !settled || (needed && fresh.isPending && kept === null),
    error: fresh.error,
    withToken: github !== null,
    tokenRejected: fresh.data?.tokenRejected === true,
    refresh: () => setAsked((count) => count + 1),
  };
}

/** Typing pauses this long before a link is looked up: not one call per key. */
const SETTLE_MS = 600;

/** The details of a link field's value, under its input: for YouTube and GitHub links. */
export function LinkDetails({ kind, url }: { kind: 'youtube' | 'github_repo'; url: string }) {
  const settled = useSettled(url, SETTLE_MS);
  const ref = kind === 'youtube' ? youtubeVideoId(settled) : githubRepoRef(settled);
  if (!ref) return null;
  return <Details key={`${kind}:${ref}`} kind={kind} linkRef={ref} url={settled} />;
}

function Details({ kind, linkRef, url }: { kind: PreviewKind; linkRef: string; url: string }) {
  const { preview, loading, error, withToken, tokenRejected, refresh } = useLinkDetails(
    kind,
    linkRef,
  );

  if (loading) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {linkDetailsText.loading}
      </p>
    );
  }
  const failure =
    error instanceof LinkFetchError && error.code === 'limited'
      ? withToken
        ? linkDetailsText.limitedWithToken
        : linkDetailsText.limited
      : error
        ? linkDetailsText.unavailable
        : null;

  return (
    <div className="flex flex-col gap-2">
      {preview?.kind === 'youtube' &&
        (preview.data.status === 'ok' ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 rounded-xl border-2 border-border p-2 hover:border-primary"
          >
            <img
              src={youtubeThumbnail(preview.ref)}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              className="aspect-video w-28 shrink-0 rounded-lg bg-secondary object-cover"
            />
            <span className="flex min-w-0 flex-col">
              <span className="line-clamp-2 font-bold break-words">{preview.data.title}</span>
              {preview.data.channel && (
                <span className="truncate text-sm text-muted-foreground">
                  {linkDetailsText.videoBy(preview.data.channel)}
                </span>
              )}
            </span>
          </a>
        ) : (
          <p className="text-sm text-muted-foreground">{linkDetailsText.videoGone}</p>
        ))}
      {preview?.kind === 'github_repo' &&
        (preview.data.status === 'ok' ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex flex-col gap-1.5 rounded-xl border-2 border-border px-3 py-2 hover:border-primary"
          >
            <span className="font-bold break-words">{preview.data.full_name}</span>
            {preview.data.description && (
              <span className="line-clamp-3 text-sm break-words text-sidebar-foreground">
                {preview.data.description}
              </span>
            )}
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span className="flex items-center gap-1">
                <Star aria-hidden="true" className="size-4" />
                {linkDetailsText.stars(preview.data.stars)}
              </span>
              {preview.data.languages.length > 0 && (
                <span>{preview.data.languages.join(', ')}</span>
              )}
              {preview.data.pushed_at && (
                <span>{linkDetailsText.pushed(formatOnDay(preview.data.pushed_at))}</span>
              )}
              {preview.data.private && <span>{linkDetailsText.private}</span>}
              {preview.data.archived && <span>{linkDetailsText.archived}</span>}
            </span>
            {preview.data.topics.length > 0 && (
              <span className="flex flex-wrap gap-1">
                {preview.data.topics.slice(0, 6).map((topic) => (
                  <span
                    key={topic}
                    className="rounded-full bg-secondary px-2 py-0.5 text-xs font-bold text-sidebar-foreground"
                  >
                    {topic}
                  </span>
                ))}
              </span>
            )}
            {preview.data.tree && preview.data.tree.length > 0 && (
              <span className="text-sm text-muted-foreground">
                {linkDetailsText.readForAi(
                  preview.data.readme !== null && preview.data.readme !== undefined,
                  preview.data.tree.filter((path) => !path.endsWith('/')).length,
                  preview.data.tree_truncated === true,
                )}
              </span>
            )}
          </a>
        ) : (
          <p className="text-sm text-muted-foreground">
            {withToken && !tokenRejected
              ? linkDetailsText.repoGoneWithToken
              : linkDetailsText.repoGone}
          </p>
        ))}
      {failure && <p className="text-sm text-muted-foreground">{failure}</p>}
      {tokenRejected && (
        <p className="text-sm text-muted-foreground">{linkDetailsText.tokenRejected}</p>
      )}
      {preview && (
        <Button
          variant="ghost"
          size="sm"
          className="h-9 self-start px-2 text-sm font-bold text-muted-foreground"
          onClick={refresh}
        >
          <RefreshCw aria-hidden="true" className="size-4" />
          {linkDetailsText.refresh}
        </Button>
      )}
    </div>
  );
}
