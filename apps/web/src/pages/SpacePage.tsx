import type { Space } from '@damdipedia/shared';
import { BookOpen, Plus, Settings } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { LoadError, Loading, PageTitle, SpaceDot } from '@/components/common';
import { EmptyCard } from '@/components/EmptyCard';
import { MoreMenu } from '@/components/MoreMenu';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useSpaces } from '@/data/queries';
import { NewEntryDialog } from '@/entry/NewEntryDialog';
import { spacesText } from '@/texts/spaces';
import { SpaceViews } from '@/views/SpaceViews';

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

      <SpaceViews spaceId={space.id} />
      <NewEntryDialog spaceId={space.id} open={picking} onOpenChange={setPicking} />
    </>
  );
}
