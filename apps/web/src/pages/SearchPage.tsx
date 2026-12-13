import { PageTitle } from '../components/common';
import { EmptyCard } from '../components/EmptyCard';
import { searchText } from '../texts/app';

export function SearchPage() {
  return (
    <>
      <PageTitle>{searchText.title}</PageTitle>
      <EmptyCard>{searchText.empty}</EmptyCard>
    </>
  );
}
