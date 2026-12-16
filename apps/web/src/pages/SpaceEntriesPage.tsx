import type { Space } from '@damdipedia/shared';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { BackLink, LoadError, Loading, PageTitle } from '@/components/common';
import { EmptyCard } from '@/components/EmptyCard';
import { Button } from '@/components/ui/button';
import { useSpaces } from '@/data/queries';
import { NewEntryDialog } from '@/entry/NewEntryDialog';
import { spacesText } from '@/texts/spaces';
import { SpaceViews } from '@/views/SpaceViews';

/** The entries of a space and their views, in « Plus » when the space follows skills (spec 7). */
export function SpaceEntriesPage() {
  const { spaceId = '' } = useParams();
  const spaces = useSpaces();

  if (spaces.isPending) return <Loading />;
  if (spaces.isError)
    return <LoadError error={spaces.error} onRetry={() => void spaces.refetch()} />;
  const space = spaces.data.find((candidate) => candidate.id === spaceId);
  if (!space) return <EmptyCard>{spacesText.notFound}</EmptyCard>;
  return <SpaceEntries key={space.id} space={space} />;
}

function SpaceEntries({ space }: { space: Space }) {
  const [picking, setPicking] = useState(false);
  return (
    <>
      <BackLink to={`/espaces/${space.id}`}>{spacesText.backTo(space.name)}</BackLink>
      <PageTitle>{spacesText.entriesTitle(space.name)}</PageTitle>
      <Button className="self-start" onClick={() => setPicking(true)}>
        <Plus aria-hidden="true" className="size-5" />
        {spacesText.newEntry}
      </Button>
      <SpaceViews spaceId={space.id} />
      <NewEntryDialog spaceId={space.id} open={picking} onOpenChange={setPicking} />
    </>
  );
}
