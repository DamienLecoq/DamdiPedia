import type { TierPlacement } from '@damdipedia/shared';
import { describe, expect, it } from 'vitest';
import type { SpaceEntry } from '../src/data/repo';
import { nextTierColor, nextTierLabel, placeAt, tierRows } from '../src/views/tiers';

const TIERS = [
  { id: 's', label: 'S', color: 'pink' as const },
  { id: 'a', label: 'A', color: 'orange' as const },
];

function entry(id: string): SpaceEntry {
  return {
    id,
    type_id: 'type',
    title: id,
    fields: {},
    updated_at: '2026-12-23T10:00:00Z',
    created_at: '2026-12-23T10:00:00Z',
  };
}

function placed(entry_id: string, tier: string, rank: number): TierPlacement {
  return { view_id: 'view', entry_id, tier, rank };
}

describe('tierRows', () => {
  it('puts each entry in its tier by rank, and the others under, in the order of the view', () => {
    const shown = ['zelda', 'hades', 'celeste', 'tunic'].map(entry);
    const { rows, unplaced } = tierRows(TIERS, shown, [
      placed('zelda', 's', 2),
      placed('hades', 's', 1),
      placed('celeste', 'gone', 0),
      // Filtered out of the view, or in the trash: it keeps its place without showing.
      placed('mario', 'a', 0),
    ]);
    expect(rows.map((row) => row.entries.map((item) => item.id))).toEqual([['hades', 'zelda'], []]);
    expect(unplaced.map((item) => item.id)).toEqual(['celeste', 'tunic']);
  });
});

describe('placeAt', () => {
  const saved = [placed('a', 's', 0), placed('b', 's', 1), placed('c', 's', 3)];

  it('falls between its neighbours, or past the ends', () => {
    expect(placeAt('x', 's', 1, ['a', 'b', 'c'], saved)).toEqual([
      { entry_id: 'x', tier: 's', rank: 0.5 },
    ]);
    expect(placeAt('x', 's', 0, ['a', 'b', 'c'], saved)).toEqual([
      { entry_id: 'x', tier: 's', rank: -1 },
    ]);
    expect(placeAt('x', 's', 9, ['a', 'b', 'c'], saved)).toEqual([
      { entry_id: 'x', tier: 's', rank: 4 },
    ]);
    expect(placeAt('x', 'a', 0, [], saved)).toEqual([{ entry_id: 'x', tier: 'a', rank: 0 }]);
  });

  it('numbers the whole tier again when two neighbours share a rank', () => {
    const tied = [placed('a', 's', 1), placed('b', 's', 1)];
    expect(placeAt('x', 's', 1, ['a', 'b'], tied)).toEqual([
      { entry_id: 'a', tier: 's', rank: 0 },
      { entry_id: 'x', tier: 's', rank: 1 },
      { entry_id: 'b', tier: 's', rank: 2 },
    ]);
  });
});

describe('a new tier', () => {
  it('takes the next letter and the next colour', () => {
    expect(nextTierLabel(TIERS)).toBe('B');
    expect(nextTierLabel([{ id: 's', label: 'S', color: 'pink' }])).toBe('A');
    expect(nextTierLabel([{ id: 'x', label: 'Top', color: 'pink' }])).toBe('Autre');
    expect(nextTierColor(TIERS)).toBe('amber');
    expect(nextTierColor([{ id: 'x', label: 'X', color: 'slate' }])).toBe('pink');
  });
});
