import { Star, StarHalf } from 'lucide-react';
import { formatDecimal } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { viewsText } from '@/texts/views';

/**
 * A mark out of 20 as stars (spec 10.3): 20 is 5 stars, with half stars, so one star is 4 points.
 * Screen readers hear the mark itself.
 */
export function Stars({ value, className }: { value: number; className?: string }) {
  const halves = Math.round(Math.min(20, Math.max(0, value)) / 2);
  return (
    <span
      role="img"
      aria-label={viewsText.stars(formatDecimal(value))}
      className={cn('inline-flex shrink-0 items-center gap-0.5', className)}
    >
      {[0, 1, 2, 3, 4].map((index) => {
        const filled = halves - index * 2;
        return (
          <span key={index} className="relative inline-flex">
            <Star
              aria-hidden="true"
              className={cn(
                'size-4',
                filled >= 2 ? 'fill-current text-[#ffd37a]' : 'text-muted-foreground/60',
              )}
            />
            {filled === 1 && (
              <StarHalf
                aria-hidden="true"
                className="absolute inset-0 size-4 fill-current text-[#ffd37a]"
              />
            )}
          </span>
        );
      })}
    </span>
  );
}
