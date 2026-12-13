import { SPACE_COLOR_KEYS, SPACE_COLORS, type SpaceColor } from '@/lib/space-colors';
import { TYPE_ICONS } from '@/lib/type-icons';
import { cn } from '@/lib/utils';
import { spaceColorLabels } from '@/texts/spaces';
import { typeIconLabels } from '@/texts/types';

export function ColorSwatches({
  value,
  onChange,
  labelledBy,
}: {
  value: SpaceColor;
  onChange: (color: SpaceColor) => void;
  labelledBy: string;
}) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="flex flex-wrap gap-2">
      {SPACE_COLOR_KEYS.map((key) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          aria-label={spaceColorLabels[key]}
          onClick={() => onChange(key)}
          className={cn(
            'flex size-11 items-center justify-center rounded-full border-2',
            value === key ? 'border-foreground' : 'border-transparent hover:border-border-strong',
          )}
        >
          <span className="size-7 rounded-full" style={{ backgroundColor: SPACE_COLORS[key] }} />
        </button>
      ))}
    </div>
  );
}

export function IconPicker({
  value,
  onChange,
  labelledBy,
}: {
  value: string;
  onChange: (icon: string) => void;
  labelledBy: string;
}) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="flex flex-wrap gap-1.5">
      {Object.entries(TYPE_ICONS).map(([name, Icon]) => (
        <button
          key={name}
          type="button"
          role="radio"
          aria-checked={value === name}
          aria-label={typeIconLabels[name] ?? name}
          onClick={() => onChange(name)}
          className={cn(
            'flex size-11 items-center justify-center rounded-xl border-2',
            value === name
              ? 'border-primary bg-accent text-accent-foreground'
              : 'border-transparent text-sidebar-foreground hover:bg-secondary',
          )}
        >
          <Icon aria-hidden="true" className="size-5" />
        </button>
      ))}
    </div>
  );
}
