import { formatDuration, totalOfDays, type Day } from '@damdipedia/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { formatAverage } from '@/lib/numbers';
import { calendarText } from '@/texts/calendar';

/** The month or the year shown, what it adds up to, and the way to those around it. */
export function PeriodHeader({
  id,
  title,
  days,
  empty,
  previous,
  next,
  onPrevious,
  onNext,
  children,
}: {
  id: string;
  title: string;
  /** Its days, null until they are read. */
  days: readonly Day[] | null;
  /** What is said of a period that held nothing. */
  empty: string;
  previous: string;
  next: string;
  onPrevious: () => void;
  onNext: () => void;
  /** Before the arrows. */
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-1">
      <h2 id={id} className="text-lg font-extrabold sm:text-[22px]">
        {title}
      </h2>
      <div className="ml-auto flex items-center">
        {children}
        <Button
          variant="ghost"
          size="icon"
          className="w-10 sm:w-11"
          aria-label={previous}
          onClick={onPrevious}
        >
          <ChevronLeft aria-hidden="true" className="size-5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="w-10 sm:w-11"
          aria-label={next}
          onClick={onNext}
        >
          <ChevronRight aria-hidden="true" className="size-5" />
        </Button>
      </div>
      <p className="min-h-6 basis-full text-[15px] font-bold text-muted-foreground sm:text-base">
        {days && <Totals days={days} empty={empty} />}
      </p>
    </div>
  );
}

/** « 12 séances · 14 h 30 · 23 avancées · 3,8 ★ en moyenne ». */
function Totals({ days, empty }: { days: readonly Day[]; empty: string }) {
  const total = totalOfDays(days);
  const facts = [
    total.sessions > 0 && calendarText.sessions(total.sessions),
    total.minutes > 0 && formatDuration(total.minutes),
    total.advances > 0 && calendarText.advances(total.advances),
  ].filter(Boolean);
  if (total.average === null) return facts.join(' · ') || empty;
  return (
    <>
      {[...facts, ''].join(' · ')}
      <span className="whitespace-nowrap text-[#ffd37a]">{formatAverage(total.average)} ★</span>
      <span className="max-sm:sr-only"> {calendarText.onAverage}</span>
    </>
  );
}
