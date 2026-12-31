import { formatDuration } from '@damdipedia/shared';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { SessionSummary } from '@/data/repo';

/**
 * A session as a card, the same in the Journal, in the calendar and on the page of its space: what
 * situates it (its spaces, or its day in a space) and its duration, then the start of its text, and
 * its first photo beside (step 12). Opens the session.
 */
export function SessionCard({
  session,
  label,
  picture,
}: {
  session: Pick<SessionSummary, 'id' | 'duration_min' | 'content_text' | 'picture_id'>;
  label: ReactNode;
  /** The link of its first photo, once read. */
  picture?: string | undefined;
}) {
  return (
    <Link
      to={`/fiches/${session.id}`}
      className="flex items-start gap-4 rounded-2xl border-2 border-border bg-card px-5 py-4 hover:border-border-strong"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-extrabold">
          {label}
          {session.duration_min !== null && (
            <span className="text-muted-foreground">{formatDuration(session.duration_min)}</span>
          )}
        </span>
        <span className="line-clamp-4 whitespace-pre-line text-sidebar-foreground">
          {session.content_text}
        </span>
      </span>
      {session.picture_id !== null && (
        <span
          aria-hidden="true"
          className="size-20 shrink-0 overflow-hidden rounded-xl border-2 border-border bg-secondary"
        >
          {picture && (
            <img src={picture} alt="" loading="lazy" className="size-full object-cover" />
          )}
        </span>
      )}
    </Link>
  );
}
