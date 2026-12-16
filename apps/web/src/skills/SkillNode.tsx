import type { SkillLevel } from '@damdipedia/shared';
import { Check, Star } from 'lucide-react';
import { cn } from '@/lib/utils';

/** The colour of each level, from grey to bright green: the only game on the screen (P2). */
const LEVEL_COLORS: Record<SkillLevel, { background: string; ink: string }> = {
  0: { background: '#2A333D', ink: '#9AA6B2' },
  1: { background: '#1F4A2E', ink: '#A8EBBB' },
  2: { background: '#2E7A45', ink: '#E6FFEC' },
  3: { background: '#45B066', ink: '#0B1A10' },
  4: { background: '#7EDB98', ink: '#0B1A10' },
};

/** The round face of a skill, in the path and in the tree. */
export function SkillBadge({
  level,
  open = false,
  faded = false,
  className,
}: {
  level: SkillLevel;
  /** Its panel is open. */
  open?: boolean;
  /** A skill of another space, in the tree. */
  faded?: boolean;
  className?: string;
}) {
  const colors = LEVEL_COLORS[level];
  const Icon = level === 4 ? Check : Star;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex h-[66px] w-[72px] shrink-0 items-center justify-center rounded-full shadow-[inset_0_-6px_0_rgb(0_0_0/0.25)]',
        open && 'ring-4 ring-primary ring-offset-4 ring-offset-background',
        faded && 'opacity-50',
        className,
      )}
      style={{ background: colors.background, color: colors.ink }}
    >
      <Icon className="size-7" strokeWidth={2.75} />
    </span>
  );
}
