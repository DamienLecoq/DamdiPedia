import { TIER_COLORS, type Tier, type TierColor, type TierPlacement } from '@damdipedia/shared';
import type { NewPlacement, SpaceEntry } from '@/data/repo';
import { SPACE_COLORS } from '@/lib/space-colors';

/** The colour a tier is painted with: the space colours, and an amber of the same brightness. */
export const TIER_COLOR_VALUES: Record<TierColor, string> = {
  ...SPACE_COLORS,
  amber: '#ffc94d',
};

/** A tier of a tier list as shown: its entries in their order. */
export interface TierRow {
  tier: Tier;
  entries: SpaceEntry[];
}

/**
 * The rows of a tier list: each tier with the entries placed in it, by rank, then the entries not
 * placed yet, in the order of the view. Only the entries the view shows count: one filtered out,
 * or in the trash, keeps its place without showing. A place in a tier gone reads as not placed.
 */
export function tierRows(
  tiers: readonly Tier[],
  shown: readonly SpaceEntry[],
  placements: readonly TierPlacement[],
): { rows: TierRow[]; unplaced: SpaceEntry[] } {
  const byId = new Map(shown.map((entry) => [entry.id, entry]));
  const placed = new Set<string>();
  const sorted = [...placements].sort(
    (a, b) => a.rank - b.rank || a.entry_id.localeCompare(b.entry_id),
  );
  const rows = tiers.map((tier) => ({
    tier,
    entries: sorted.flatMap((placement) => {
      const entry = byId.get(placement.entry_id);
      if (placement.tier !== tier.id || !entry) return [];
      placed.add(entry.id);
      return [entry];
    }),
  }));
  return { rows, unplaced: shown.filter((entry) => !placed.has(entry.id)) };
}

/** Ranks closer than this are written again, all of the tier. */
const MIN_GAP = 1e-9;

/**
 * An entry put in a tier, before the entry at `index` of it (at the end past the last). `others`:
 * the entries of that tier, in order, without the one moved. Its rank falls between its
 * neighbours'; when they are too close, the whole tier is numbered again.
 */
export function placeAt(
  entryId: string,
  tier: string,
  index: number,
  others: readonly string[],
  placements: readonly TierPlacement[],
): NewPlacement[] {
  const rankOf = new Map(placements.map((placement) => [placement.entry_id, placement.rank]));
  const at = Math.max(0, Math.min(index, others.length));
  const before = at > 0 ? rankOf.get(others[at - 1] ?? '') : undefined;
  const after = at < others.length ? rankOf.get(others[at] ?? '') : undefined;
  let rank: number;
  if (before === undefined && after === undefined) rank = 0;
  else if (before === undefined) rank = (after ?? 0) - 1;
  else if (after === undefined) rank = before + 1;
  else rank = (before + after) / 2;
  const crowded = before !== undefined && after !== undefined && after - before < MIN_GAP;
  if (!crowded && Number.isFinite(rank)) return [{ entry_id: entryId, tier, rank }];
  return [...others.slice(0, at), entryId, ...others.slice(at)].map((id, position) => ({
    entry_id: id,
    tier,
    rank: position,
  }));
}

/** A tier id not used yet. */
export function newTierId(tiers: readonly Tier[]): string {
  let id: string;
  do {
    id = `t${Math.random().toString(36).slice(2, 8)}`;
  } while (tiers.some((tier) => tier.id === id));
  return id;
}

/** The name of a tier added under the others: the letter after the last one's, or "Autre". */
export function nextTierLabel(tiers: readonly Tier[]): string {
  const last = tiers.at(-1)?.label.trim().toUpperCase() ?? '';
  if (last === 'S' || last === '') return 'A';
  return /^[A-Y]$/.test(last) ? String.fromCharCode(last.charCodeAt(0) + 1) : 'Autre';
}

/** The colour of a tier added under the others: the next one of the palette. */
export function nextTierColor(tiers: readonly Tier[]): TierColor {
  const last = tiers.at(-1)?.color;
  const index = last ? TIER_COLORS.indexOf(last) : -1;
  return TIER_COLORS[(index + 1) % TIER_COLORS.length] ?? 'slate';
}
