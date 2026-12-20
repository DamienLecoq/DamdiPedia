import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { common } from '@/texts/common';
import { Button } from './ui/button';
import { Checkbox } from './ui/form-controls';

/**
 * One line of a review before applying (the Librarian's proposals, a new space's types): checked
 * by default, with its details to change behind « Détails ».
 */
export function LineItem({
  id,
  label,
  detail,
  checked,
  onCheckedChange,
  open,
  onOpenChange,
  className,
  children,
}: {
  id: string;
  label: string;
  detail?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** For the line itself: an indent under the one it belongs to. */
  className?: string;
  children?: ReactNode;
}) {
  return (
    <li
      className={cn(
        'flex flex-col gap-3 rounded-xl border-2 p-4',
        checked ? 'border-border-strong' : 'border-border',
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <Checkbox
          id={id}
          className="mt-0.5 size-6"
          checked={checked}
          aria-describedby={detail ? `${id}-detail` : undefined}
          onChange={(event) => onCheckedChange(event.target.checked)}
        />
        {/* On a phone, "Détails" goes under the text, which keeps the whole width. */}
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1 sm:flex-row sm:gap-3">
          <div className={cn('flex min-w-0 flex-1 flex-col gap-1', !checked && 'opacity-60')}>
            <label id={`${id}-label`} htmlFor={id} className="font-extrabold">
              {label}
            </label>
            {detail && (
              <p id={`${id}-detail`} className="text-[15px] text-muted-foreground">
                {detail}
              </p>
            )}
          </div>
          {children && (
            <Button
              variant="ghost"
              size="sm"
              className="-mb-2 -ml-4 shrink-0 sm:-my-1.5 sm:ml-0"
              aria-expanded={open}
              aria-controls={`${id}-more`}
              aria-describedby={`${id}-label`}
              onClick={() => onOpenChange(!open)}
            >
              {common.details}
              <ChevronDown
                aria-hidden="true"
                className={cn('size-4 transition-transform', open && 'rotate-180')}
              />
            </Button>
          )}
        </div>
      </div>
      {children && open && (
        <div id={`${id}-more`} className="flex flex-col gap-4 border-t-2 border-border pt-4">
          {children}
        </div>
      )}
    </li>
  );
}
