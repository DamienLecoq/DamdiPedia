import { formatDuration, type Space } from '@damdipedia/shared';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { FormField, LoadError, Loading, PageTitle, SpaceDot } from '@/components/common';
import { EmptyCard } from '@/components/EmptyCard';
import { NativeSelect } from '@/components/ui/form-controls';
import { Dashboard } from '@/dashboards/Dashboard';
import type { SessionSummary } from '@/data/repo';
import { useSessions, useSpaces } from '@/data/queries';
import { formatLongDay } from '@/lib/dates';
import { journalText } from '@/texts/app';
import { dashboardsText } from '@/texts/dashboards';

/**
 * The journal (spec 7): the sessions, day by day, the most recent first, filtered by space. The
 * account's dashboard is folded above them.
 */
export function JournalPage() {
  const sessions = useSessions();
  const spaces = useSpaces();
  const [params, setParams] = useSearchParams();
  const spaceFilter = params.get('espace') ?? '';
  const spaceList = spaces.data ?? [];
  // Folded at first (spec 7): its widgets load once it is opened.
  const [dashboardOpen, setDashboardOpen] = useState(false);

  let body;
  if (sessions.isPending) body = <Loading />;
  else if (sessions.isError)
    body = <LoadError error={sessions.error} onRetry={() => void sessions.refetch()} />;
  else {
    const shown = sessions.data.filter(
      (session) => spaceFilter === '' || session.space_ids.includes(spaceFilter),
    );
    if (shown.length === 0)
      body = (
        <EmptyCard>
          {sessions.data.length === 0 ? journalText.empty : journalText.emptyFiltered}
        </EmptyCard>
      );
    else body = <SessionDays sessions={shown} spaces={spaceList} />;
  }

  return (
    <>
      <PageTitle>{journalText.title}</PageTitle>
      <details
        open={dashboardOpen}
        onToggle={(event) => setDashboardOpen(event.currentTarget.open)}
        className="group rounded-2xl border-2 border-border"
      >
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-2xl px-4 text-[17px] font-extrabold hover:bg-secondary [&::-webkit-details-marker]:hidden">
          <ChevronRight
            aria-hidden="true"
            className="size-5 transition-transform group-open:rotate-90"
          />
          {dashboardsText.globalTitle}
        </summary>
        {dashboardOpen && (
          <div className="px-4 pt-1 pb-4">
            <Dashboard spaceId={null} />
          </div>
        )}
      </details>
      {spaceList.length > 0 && (
        <FormField label={journalText.filter} htmlFor="journal-space" className="sm:max-w-80">
          <NativeSelect
            id="journal-space"
            value={spaceFilter}
            onChange={(event) =>
              setParams(event.target.value ? { espace: event.target.value } : {}, {
                replace: true,
              })
            }
          >
            <option value="">{journalText.allSpaces}</option>
            {spaceList.map((space) => (
              <option key={space.id} value={space.id}>
                {space.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}
      {body}
    </>
  );
}

function SessionDays({ sessions, spaces }: { sessions: SessionSummary[]; spaces: Space[] }) {
  const days = new Map<string, SessionSummary[]>();
  for (const session of sessions) {
    const day = session.date ?? '';
    days.set(day, [...(days.get(day) ?? []), session]);
  }
  const spaceById = new Map(spaces.map((space) => [space.id, space]));

  return (
    <div className="flex flex-col gap-7">
      {[...days].map(([day, list]) => (
        <section key={day} aria-labelledby={`day-${day || 'none'}`} className="flex flex-col gap-3">
          <h2 id={`day-${day || 'none'}`} className="text-lg font-extrabold">
            {day ? formatLongDay(day) : journalText.noDate}
          </h2>
          <ul className="flex flex-col gap-3">
            {list.map((session) => (
              <li key={session.id}>
                <Link
                  to={`/fiches/${session.id}`}
                  className="flex flex-col gap-2 rounded-2xl border-2 border-border bg-card px-5 py-4 hover:border-border-strong"
                >
                  <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-extrabold">
                    {session.space_ids.map((id) => {
                      const space = spaceById.get(id);
                      return (
                        space && (
                          <span key={id} className="flex items-center gap-2">
                            <SpaceDot color={space.color} />
                            {space.name}
                          </span>
                        )
                      );
                    })}
                    {session.duration_min !== null && (
                      <span className="text-muted-foreground">
                        {formatDuration(session.duration_min)}
                      </span>
                    )}
                  </span>
                  <span className="line-clamp-4 whitespace-pre-line text-sidebar-foreground">
                    {session.content_text}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
