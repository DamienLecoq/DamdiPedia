import { formatDuration } from '@damdipedia/shared';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { SessionSummary } from '@/data/repo';

/**
 * A session as a card, the same in the Journal and on the page of its space: what situates it (its
 * spaces in the Journal, its day in a space) and its duration, then the start of its text. Opens
 * the session.
 */
export function SessionCard({ session, label }: { session: SessionSummary; label: ReactNode }) {
  return (
    <Link
      to={`/fiches/${session.id}`}
      className="flex flex-col gap-2 rounded-2xl border-2 border-border bg-card px-5 py-4 hover:border-border-strong"
    >
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-extrabold">
        {label}
        {session.duration_min !== null && (
          <span className="text-muted-foreground">{formatDuration(session.duration_min)}</span>
        )}
      </span>
      <span className="line-clamp-4 whitespace-pre-line text-sidebar-foreground">
        {session.content_text}
      </span>
    </Link>
  );
}
