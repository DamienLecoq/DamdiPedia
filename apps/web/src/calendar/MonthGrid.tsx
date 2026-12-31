import { formatDuration, spacesOfDay, type Day, type Space } from '@damdipedia/shared';
import { Check } from 'lucide-react';
import { SpaceDot } from '@/components/common';
import { calendarDays, dayDate, formatFullDay } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { calendarText } from '@/texts/calendar';
import { viewsText } from '@/texts/views';

/** At most this many spaces named in a day, and this many dots when there is no room for names. */
const NAMED = 2;
const DOTS = 4;

/** "Mercredi 30 décembre, 4 étoiles sur 5, 2 séances, 3 avancées": a day for screen readers. */
function dayLabel(day: string, at: Day | undefined): string {
  if (!at) return formatFullDay(day);
  return [
    formatFullDay(day),
    at.rating !== null && calendarText.stars(at.rating),
    at.note.trim() !== '' && calendarText.withWords,
    at.sessions.length > 0 && calendarText.sessions(at.sessions.length),
    at.advances > 0 && calendarText.advances(at.advances),
  ]
    .filter(Boolean)
    .join(', ');
}

/**
 * A month in weeks (step 14): in each day, its mark, the spaces of its sessions, the start of its
 * words, how many things moved forward and the time spent. A narrow grid, on a phone, keeps to dots
 * and numbers: the day chosen says the rest.
 */
export function MonthGrid({
  month,
  today,
  chosen,
  days,
  spaces,
  onChoose,
}: {
  month: string;
  today: string;
  chosen: string | null;
  /** Null until they are read: the month shows without what its days hold. */
  days: Map<string, Day> | null;
  spaces: Map<string, Space>;
  onChoose: (day: string) => void;
}) {
  return (
    <div className="@container">
      <div className="grid grid-cols-7 overflow-hidden rounded-xl border-2 border-border">
        {viewsText.weekDays.map((weekDay) => (
          <p
            key={weekDay}
            aria-hidden="true"
            className="border-b-2 border-border bg-secondary py-1.5 text-center text-xs font-extrabold text-muted-foreground"
          >
            {weekDay}
          </p>
        ))}
        {calendarDays(month).map((day, index) => {
          const at = days?.get(day);
          return (
            <button
              key={day}
              type="button"
              aria-pressed={chosen === day}
              aria-current={day === today ? 'date' : undefined}
              aria-label={dayLabel(day, at)}
              onClick={() => onChoose(day)}
              className={cn(
                'flex min-h-16 min-w-0 flex-col gap-1 border-border p-1 text-left focus-visible:-outline-offset-3 @xl:min-h-28 @xl:p-1.5',
                index % 7 !== 6 && 'border-r',
                index >= 7 && 'border-t',
                !day.startsWith(month) && 'bg-secondary/40 text-muted-foreground',
                chosen === day ? 'bg-accent' : 'hover:bg-secondary',
              )}
            >
              <span className="flex w-full items-center justify-between gap-1">
                <span
                  className={cn(
                    'rounded-md py-0.5 text-sm font-extrabold @xl:mx-0 @xl:px-1.5',
                    day === today && '-ml-1 bg-primary px-1 text-primary-foreground',
                  )}
                >
                  {dayDate(day).getDate()}
                </span>
                {at && at.rating !== null && (
                  <span className="text-[11px] font-extrabold whitespace-nowrap text-[#ffd37a] @xl:text-xs">
                    <span className="@2xl:hidden">{at.rating}★</span>
                    <span className="hidden @2xl:inline">{'★'.repeat(at.rating)}</span>
                  </span>
                )}
              </span>
              {at && <DayContent at={at} spaces={spaces} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function DayContent({ at, spaces }: { at: Day; spaces: Map<string, Space> }) {
  const bySpace = spacesOfDay(at);
  return (
    <>
      {bySpace.length > 0 && (
        <>
          <span className="flex flex-wrap gap-1 @xl:hidden">
            {bySpace.slice(0, DOTS).map((one) => (
              <SpaceDot
                key={one.space_id}
                color={spaces.get(one.space_id)?.color ?? null}
                size={7}
              />
            ))}
          </span>
          <span className="hidden w-full flex-col gap-0.5 text-xs font-bold @xl:flex">
            {bySpace.slice(0, NAMED).map((one) => {
              const space = spaces.get(one.space_id);
              return (
                <span key={one.space_id} className="flex min-w-0 items-center gap-1.5">
                  <SpaceDot color={space?.color ?? null} size={8} />
                  <span className="min-w-0 truncate">{space?.name ?? calendarText.session}</span>
                </span>
              );
            })}
            {bySpace.length > NAMED && (
              <span className="text-muted-foreground">
                {calendarText.more(bySpace.length - NAMED)}
              </span>
            )}
          </span>
        </>
      )}
      {at.note.trim() !== '' && (
        <span className="hidden w-full text-xs text-muted-foreground italic @xl:line-clamp-2">
          {at.note}
        </span>
      )}
      <span className="mt-auto flex w-full items-center justify-between gap-1 text-xs font-extrabold">
        {at.advances > 0 && (
          <span className="flex items-center gap-0.5 text-accent-foreground">
            <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />
            {at.advances}
          </span>
        )}
        {at.minutes > 0 && (
          <span className="ml-auto hidden text-muted-foreground @xl:inline">
            {formatDuration(at.minutes)}
          </span>
        )}
      </span>
    </>
  );
}
