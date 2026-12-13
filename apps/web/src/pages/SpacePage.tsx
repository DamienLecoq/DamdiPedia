import type { Space } from '@damdipedia/shared';
import { BookOpen, Plus, Settings } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { LoadError, Loading, PageTitle, SpaceDot, TypeIcon } from '@/components/common';
import { EmptyCard } from '@/components/EmptyCard';
import { MoreMenu } from '@/components/MoreMenu';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useSpaceEntries, useSpaces, useTypes } from '@/data/queries';
import { NewEntryDialog } from '@/entry/NewEntryDialog';
import { formatDay } from '@/lib/dates';
import { common } from '@/texts/common';
import { spacesText } from '@/texts/spaces';

export function SpacePage() {
  const { spaceId = '' } = useParams();
  const spaces = useSpaces();

  if (spaces.isPending) return <Loading />;
  if (spaces.isError)
    return <LoadError error={spaces.error} onRetry={() => void spaces.refetch()} />;
  const space = spaces.data.find((candidate) => candidate.id === spaceId);
  if (!space) return <EmptyCard>{spacesText.notFound}</EmptyCard>;
  // Keyed by space: moving to another space starts from a closed dialog.
  return <SpaceView key={space.id} space={space} />;
}

function SpaceView({ space }: { space: Space }) {
  const [picking, setPicking] = useState(false);

  return (
    <>
      <header className="flex items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <SpaceDot color={space.color} size={14} />
            <PageTitle className="truncate">{space.name}</PageTitle>
            {space.archived_at && (
              <span className="shrink-0 rounded-full border-2 border-border-strong px-3 py-0.5 text-[13px] font-extrabold text-muted-foreground">
                {spacesText.archived}
              </span>
            )}
          </div>
          {space.description && <p className="text-muted-foreground">{space.description}</p>}
        </div>
        <MoreMenu>
          <DropdownMenuItem asChild>
            <Link to={`/journal?espace=${space.id}`}>
              <BookOpen aria-hidden="true" />
              {spacesText.sessions}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to={`/espaces/${space.id}/reglages`}>
              <Settings aria-hidden="true" />
              {spacesText.settings}
            </Link>
          </DropdownMenuItem>
        </MoreMenu>
      </header>

      <Button className="self-start" onClick={() => setPicking(true)}>
        <Plus aria-hidden="true" className="size-5" />
        {spacesText.newEntry}
      </Button>

      <SpaceEntries spaceId={space.id} />
      <NewEntryDialog spaceId={space.id} open={picking} onOpenChange={setPicking} />
    </>
  );
}

function SpaceEntries({ spaceId }: { spaceId: string }) {
  const entries = useSpaceEntries(spaceId);
  const types = useTypes();

  if (entries.isPending) return <Loading />;
  if (entries.isError) {
    return <LoadError error={entries.error} onRetry={() => void entries.refetch()} />;
  }
  if (entries.data.length === 0) return <EmptyCard>{spacesText.noEntries}</EmptyCard>;

  const typeById = new Map((types.data ?? []).map((type) => [type.id, type]));

  return (
    <section
      aria-labelledby="space-entries"
      className="overflow-hidden rounded-2xl border-2 border-border bg-card"
    >
      <h2
        id="space-entries"
        className="border-b-2 border-border px-5 py-3 text-xs font-extrabold tracking-[0.8px] text-muted-foreground uppercase"
      >
        {spacesText.entries} · {entries.data.length}
      </h2>
      <ul>
        {entries.data.map((entry) => {
          const type = typeById.get(entry.type_id);
          return (
            <li key={entry.id} className="border-b-2 border-border last:border-b-0">
              <Link
                to={`/fiches/${entry.id}`}
                className="flex min-h-14 items-center gap-3 px-5 py-2 hover:bg-secondary"
              >
                <TypeIcon
                  icon={type?.icon ?? null}
                  className="size-5 shrink-0 text-muted-foreground"
                />
                <span className="min-w-0 flex-1 truncate text-base font-extrabold">
                  {entry.title.trim() || common.untitled}
                </span>
                {type && (
                  <span className="hidden shrink-0 text-sm text-muted-foreground sm:inline">
                    {type.name}
                  </span>
                )}
                <span className="w-24 shrink-0 text-right text-sm text-muted-foreground">
                  {formatDay(entry.updated_at)}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
