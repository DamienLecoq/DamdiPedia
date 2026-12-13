import { describe, expect, it } from 'vitest';
import { formatDay, formatLongDay, formatToday, localDay } from '@/lib/dates';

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
});
