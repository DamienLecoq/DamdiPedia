/** Space colours of the PC mockup, stored as keys in `spaces.color`. */
export const SPACE_COLORS = {
  pink: '#f06595',
  orange: '#ff8a4c',
  violet: '#9b87f5',
  blue: '#5aa9ff',
  lime: '#9bd14b',
  teal: '#38d9a9',
  slate: '#9aa6b2',
} as const;

export type SpaceColor = keyof typeof SPACE_COLORS;

export const SPACE_COLOR_KEYS = Object.keys(SPACE_COLORS) as SpaceColor[];

export function isSpaceColor(value: unknown): value is SpaceColor {
  return typeof value === 'string' && Object.hasOwn(SPACE_COLORS, value);
}

/** The colour to paint; an unknown key falls back to grey. */
export function spaceColorValue(key: string | null): string {
  return isSpaceColor(key) ? SPACE_COLORS[key] : SPACE_COLORS.slate;
}

/** The least used colour, in palette order, so that new spaces look different. */
export function nextSpaceColor(used: readonly (string | null)[]): SpaceColor {
  const counts = new Map(SPACE_COLOR_KEYS.map((key) => [key, 0]));
  for (const key of used) if (isSpaceColor(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
  let best: SpaceColor = 'pink';
  for (const key of SPACE_COLOR_KEYS) {
    if ((counts.get(key) ?? 0) < (counts.get(best) ?? 0)) best = key;
  }
  return best;
}
