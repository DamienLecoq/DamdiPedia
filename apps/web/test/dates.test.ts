import { librarianFileRequestSchema } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import {
  formatCalendarDay,
  formatDay,
  formatLongDay,
  formatOnDay,
  formatToday,
  localDay,
  localMoment,
} from '@/lib/dates';
import { trashDaysLeft } from '@/data/repo';

const now = new Date(2026, 11, 13, 18, 30);

describe('dates', () => {
  it('names the days of the journal', () => {
    expect(formatLongDay('2026-12-13', now)).toBe('Aujourd’hui');
    expect(formatLongDay('2026-12-12', now)).toBe('Hier');
    expect(formatLongDay('2026-12-11', now)).toBe('Vendredi 11 décembre');
    expect(formatLongDay('2025-06-03', now)).toBe('Mardi 3 juin 2025');
  });

  it('writes the first of the month "1er"', () => {
    expect(formatLongDay('2026-12-01', now)).toBe('Mardi 1er décembre');
    expect(formatDay(new Date(2026, 11, 1, 9).toISOString(), now)).toBe('1er déc.');
    expect(formatToday(new Date(2026, 11, 1))).toBe('Mardi 1er décembre');
    expect(formatToday(new Date(2026, 11, 21))).toBe('Lundi 21 décembre');
  });

  it('gives the local day', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });

  it('gives the local moment with its offset, as the api Worker reads it', () => {
    const date = new Date(2026, 11, 13, 18, 42, 7);
    const moment = localMoment(date);
    expect(moment).toMatch(/^2026-12-13T18:42:07[+-]\d{2}:\d{2}$/);
    expect(new Date(moment).getTime()).toBe(date.getTime());
    expect(librarianFileRequestSchema.shape.now.safeParse(moment).success).toBe(true);
  });

  it('writes a day of the calendar in full', () => {
    expect(formatCalendarDay('2026-12-01')).toBe('1er décembre 2026');
    expect(formatCalendarDay('2026-12-13')).toBe('13 décembre 2026');
  });
});

describe('formatOnDay', () => {
  const noon = new Date(2026, 11, 14, 12, 0);
  it('puts "le" before a date, not before today or yesterday', () => {
    expect(formatOnDay(new Date(2026, 11, 14, 9, 0).toISOString(), noon)).toBe('aujourd’hui');
    expect(formatOnDay(new Date(2026, 11, 13, 9, 0).toISOString(), noon)).toBe('hier');
    expect(formatOnDay(new Date(2027, 0, 13, 9, 0).toISOString(), noon)).toBe('le 13 janv. 2027');
  });
});

describe('trashDaysLeft', () => {
  it('counts the whole days left before the purge', () => {
    const deleted = '2026-12-14T10:00:00Z';
    expect(trashDaysLeft(deleted, new Date('2026-12-14T11:00:00Z'))).toBe(30);
    expect(trashDaysLeft(deleted, new Date('2026-12-15T10:00:00Z'))).toBe(29);
    expect(trashDaysLeft(deleted, new Date('2027-01-13T10:00:00Z'))).toBe(0);
  });
});
