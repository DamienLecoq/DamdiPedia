import { MAX_TIERS, TIER_COLORS, type Tier, type TierColor } from '@damdipedia/shared';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { viewsText } from '@/texts/views';
import { newTierId, nextTierColor, nextTierLabel, TIER_COLOR_VALUES } from './tiers';

/** The tiers of a tier list, from the best: renamed, recoloured, moved, added, taken away. */
export function TierEditor({
  tiers,
  onChange,
}: {
  tiers: Tier[];
  onChange: (tiers: Tier[]) => void;
}) {
  function changeTier(index: number, patch: Partial<Tier>) {
    onChange(tiers.map((tier, at) => (at === index ? { ...tier, ...patch } : tier)));
  }

  function swap(index: number, other: number) {
    const next = [...tiers];
    const a = next[index];
    const b = next[other];
    if (!a || !b) return;
    next[index] = b;
    next[other] = a;
    onChange(next);
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{viewsText.tiersIntro}</p>
      <ul className="flex flex-col gap-2">
        {tiers.map((tier, index) => (
          <li key={tier.id} className="flex flex-wrap items-center gap-2">
            <span
              aria-hidden="true"
              className="size-9 shrink-0 rounded-lg"
              style={{ backgroundColor: TIER_COLOR_VALUES[tier.color] }}
            />
            <Input
              aria-label={viewsText.tierName(index + 1)}
              maxLength={20}
              value={tier.label}
              onChange={(event) => changeTier(index, { label: event.target.value })}
              className="w-32"
            />
            <NativeSelect
              aria-label={viewsText.tierColor(index + 1)}
              value={tier.color}
              onChange={(event) => changeTier(index, { color: event.target.value as TierColor })}
              className="w-40"
            >
              {TIER_COLORS.map((color) => (
                <option key={color} value={color}>
                  {viewsText.tierColors[color]}
                </option>
              ))}
            </NativeSelect>
            <span className="flex gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={viewsText.tierUp(index + 1)}
                disabled={index === 0}
                onClick={() => swap(index, index - 1)}
              >
                <ArrowUp aria-hidden="true" className="size-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={viewsText.tierDown(index + 1)}
                disabled={index === tiers.length - 1}
                onClick={() => swap(index, index + 1)}
              >
                <ArrowDown aria-hidden="true" className="size-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={viewsText.removeTier(index + 1)}
                disabled={tiers.length === 1}
                onClick={() => onChange(tiers.filter((_tier, at) => at !== index))}
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {tiers.length < MAX_TIERS && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() =>
            onChange([
              ...tiers,
              { id: newTierId(tiers), label: nextTierLabel(tiers), color: nextTierColor(tiers) },
            ])
          }
        >
          <Plus aria-hidden="true" className="size-4" />
          {viewsText.addTier}
        </Button>
      )}
    </div>
  );
}
