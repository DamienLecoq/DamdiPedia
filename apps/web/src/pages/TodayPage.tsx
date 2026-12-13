import { EmptyCard } from '../components/EmptyCard';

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
        <h1 className="mt-1 text-[34px] font-extrabold tracking-[-0.3px]">Salut !</h1>
      </div>
      <EmptyCard>Ici viendront une idée pour la suite et la zone « Qu’as-tu fait ? ».</EmptyCard>
    </>
  );
}
