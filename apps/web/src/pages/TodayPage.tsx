import { PageTitle } from '../components/common';
import { EmptyCard } from '../components/EmptyCard';
import { todayText } from '../texts/app';

const dateFormat = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

export function TodayPage() {
  const today = dateFormat.format(new Date());
  return (
    <>
      <div>
        <p className="text-sm font-extrabold text-muted-foreground">
          {today.charAt(0).toUpperCase() + today.slice(1)}
        </p>
        <PageTitle className="mt-1">{todayText.greeting}</PageTitle>
      </div>
      <EmptyCard>{todayText.placeholder}</EmptyCard>
    </>
  );
}
