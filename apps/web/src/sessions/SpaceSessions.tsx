import { BookOpen } from 'lucide-react';
import { Link } from 'react-router';
import { LoadError } from '@/components/common';
import { buttonVariants } from '@/components/ui/button-variants';
import { useFileLinks, useSessions } from '@/data/queries';
import { formatLongDay } from '@/lib/dates';
import { journalText } from '@/texts/app';
import { spacesText } from '@/texts/spaces';
import { SessionCard } from './SessionCard';

/** How many sessions the page of a space shows: the latest. */
const SHOWN = 3;

/**
 * The latest sessions of a space, on its page (plan, line 55): what was done there, before what is
 * followed there. Nothing while it has none; all of them are in the Journal, filtered on the space.
 */
export function SpaceSessions({ spaceId }: { spaceId: string }) {
  const sessions = useSessions();
  const here = (sessions.data ?? []).filter((session) => session.space_ids.includes(spaceId));
  const shown = here.slice(0, SHOWN);
  const pictures = useFileLinks(shown.flatMap((session) => session.picture_id ?? []));

  if (sessions.isError) {
    return <LoadError error={sessions.error} onRetry={() => void sessions.refetch()} />;
  }
  if (here.length === 0) return null;

  return (
    <section aria-labelledby="space-sessions" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id="space-sessions" className="flex-1 text-[22px] font-extrabold">
          {spacesText.recentSessions}
        </h2>
        <Link
          to={`/journal?espace=${spaceId}`}
          className={buttonVariants({ variant: 'outline', size: 'sm', className: 'shrink-0' })}
        >
          <BookOpen aria-hidden="true" className="size-5" />
          {spacesText.allSessions(here.length)}
        </Link>
      </div>
      <ul className="flex flex-col gap-3">
        {shown.map((session) => (
          <li key={session.id}>
            <SessionCard
              session={session}
              label={session.date ? formatLongDay(session.date) : journalText.noDate}
              picture={session.picture_id ? pictures.data?.[session.picture_id] : undefined}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
