import { PageTitle } from '../components/common';
import { EmptyCard } from '../components/EmptyCard';
import { journalText } from '../texts/app';

export function JournalPage() {
  return (
    <>
      <PageTitle>{journalText.title}</PageTitle>
      <EmptyCard>{journalText.empty}</EmptyCard>
    </>
  );
}
