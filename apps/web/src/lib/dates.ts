import { common } from '../texts/common';

const dayMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const longDay = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const longDayYear = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const dayMonthYear = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Formats a date the French way: the first of the month is "1er". */
function format(formatter: Intl.DateTimeFormat, date: Date): string {
  return formatter
    .formatToParts(date)
    .map((part) => (part.type === 'day' && part.value === '1' ? '1er' : part.value))
    .join('');
}

/** "aujourd’hui", "hier", "12 déc." or "12 déc. 2025". */
export function formatDay(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return common.today;
  if (days === 1) return common.yesterday;
  return format(date.getFullYear() === now.getFullYear() ? dayMonth : dayMonthYear, date);
}

/** "aujourd’hui", "hier", "le 12 déc.": a day to follow a verb. */
export function formatOnDay(iso: string, now: Date = new Date()): string {
  const day = formatDay(iso, now);
  return day === common.today || day === common.yesterday ? day : `le ${day}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "Dimanche 13 décembre": the heading of "Aujourd’hui". */
export function formatToday(now: Date = new Date()): string {
  return capitalize(format(longDay, now));
}

const pad = (value: number) => String(value).padStart(2, '0');

/** The user's day, YYYY-MM-DD, in their own time zone. */
export function localDay(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The user's date and time with their offset, "2026-12-13T18:42:05+01:00": what the AI dates from. */
export function localMoment(date: Date = new Date()): string {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const hours = pad(Math.floor(Math.abs(offset) / 60));
  const minutes = pad(Math.abs(offset) % 60);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  return `${localDay(date)}T${time}${sign}${hours}:${minutes}`;
}

/** "Jeudi 11 décembre" or "Jeudi 11 décembre 2025", from YYYY-MM-DD. */
export function formatFullDay(day: string, now: Date = new Date()): string {
  const value = dayDate(day);
  const thisYear = value.getFullYear() === now.getFullYear();
  return capitalize(format(thisYear ? longDay : longDayYear, value));
}

/** "Aujourd’hui", "Hier", "Jeudi 11 décembre" or "Jeudi 11 décembre 2025", from YYYY-MM-DD. */
export function formatLongDay(day: string, now: Date = new Date()): string {
  const days = Math.round((startOfDay(now) - dayDate(day).getTime()) / 86_400_000);
  if (days === 0) return capitalize(common.today);
  if (days === 1) return capitalize(common.yesterday);
  return formatFullDay(day, now);
}

const calendarDay = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

/** "1er décembre 2026", from YYYY-MM-DD: the value of a date field. */
export function formatCalendarDay(day: string): string {
  const [year = 0, month = 1, date = 1] = day.slice(0, 10).split('-').map(Number);
  return format(calendarDay, new Date(year, month - 1, date));
}

/** "aujourd’hui à 14:32", "hier à 09:05" or "12 déc. à 18:00". */
export function formatMoment(iso: string, now: Date = new Date()): string {
  return `${formatDay(iso, now)} à ${time.format(new Date(iso))}`;
}

const monthYear = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
const weekDayNumber = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric' });

/** The date of a day, YYYY-MM-DD, at midnight where the user is. */
export function dayDate(day: string): Date {
  const [year = 0, month = 1, date = 1] = day.slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, date);
}

/** "Décembre 2026", from YYYY-MM. */
export function formatMonth(month: string): string {
  return capitalize(monthYear.format(dayDate(`${month}-01`)));
}

const monthOnly = new Intl.DateTimeFormat('fr-FR', { month: 'long' });

/** "Décembre", from YYYY-MM: a month within its year. */
export function formatMonthName(month: string): string {
  return capitalize(monthOnly.format(dayDate(`${month}-01`)));
}

/** "Mer. 23", "Lun. 1er", from YYYY-MM-DD: a day within its month. */
export function formatWeekDay(day: string): string {
  return capitalize(format(weekDayNumber, dayDate(day)));
}

/** The month, YYYY-MM, some months before (negative) or after a month. */
export function addMonths(month: string, count: number): string {
  const date = dayDate(`${month}-01`);
  return localDay(new Date(date.getFullYear(), date.getMonth() + count, 1)).slice(0, 7);
}

/**
 * The days a calendar shows for a month, whole weeks from Monday: some of the month before and
 * after fill the first and last weeks.
 */
export function calendarDays(month: string): string[] {
  const first = dayDate(`${month}-01`);
  // Monday is 0.
  const lead = (first.getDay() + 6) % 7;
  const inMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const total = Math.ceil((lead + inMonth) / 7) * 7;
  return Array.from({ length: total }, (_, index) =>
    localDay(new Date(first.getFullYear(), first.getMonth(), 1 - lead + index)),
  );
}
