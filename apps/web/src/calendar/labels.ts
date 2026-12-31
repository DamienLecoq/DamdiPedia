import { totalOfDays, type Day } from '@damdipedia/shared';
import { formatFullDay, formatMonth } from '@/lib/dates';
import { formatAverage } from '@/lib/numbers';
import { calendarText } from '@/texts/calendar';

/** "Mercredi 30 décembre, 4 étoiles sur 5, 2 séances, 3 avancées": a day in one line. */
export function dayLabel(day: string, at: Day | undefined): string {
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

/** "Décembre 2026, 12 séances, 3,8 étoiles en moyenne": a month for screen readers. */
export function monthLabel(month: string, days: readonly Day[]): string {
  const total = totalOfDays(days);
  return [
    formatMonth(month),
    total.sessions > 0 && calendarText.sessions(total.sessions),
    total.average !== null && calendarText.averageStars(formatAverage(total.average)),
  ]
    .filter(Boolean)
    .join(', ');
}
