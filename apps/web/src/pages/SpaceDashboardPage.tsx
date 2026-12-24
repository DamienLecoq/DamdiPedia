import type { Space } from '@damdipedia/shared';
import { useParams } from 'react-router';
import { BackLink, LoadError, Loading, PageTitle } from '@/components/common';
import { EmptyCard } from '@/components/EmptyCard';
import { Dashboard } from '@/dashboards/Dashboard';
import { useSpaces } from '@/data/queries';
import { dashboardsText } from '@/texts/dashboards';
import { spacesText } from '@/texts/spaces';

/** The dashboard of a space (spec 7), from its « Plus » menu. */
export function SpaceDashboardPage() {
  const { spaceId = '' } = useParams();
  const spaces = useSpaces();

  if (spaces.isPending) return <Loading />;
  if (spaces.isError)
    return <LoadError error={spaces.error} onRetry={() => void spaces.refetch()} />;
  const space = spaces.data.find((candidate) => candidate.id === spaceId);
  if (!space) return <EmptyCard>{spacesText.notFound}</EmptyCard>;
  return <SpaceDashboard key={space.id} space={space} />;
}

function SpaceDashboard({ space }: { space: Space }) {
  return (
    <>
      <BackLink to={`/espaces/${space.id}`}>{spacesText.backTo(space.name)}</BackLink>
      <PageTitle>{dashboardsText.spaceTitle(space.name)}</PageTitle>
      <Dashboard spaceId={space.id} />
    </>
  );
}
