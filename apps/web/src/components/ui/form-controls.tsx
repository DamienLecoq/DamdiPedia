import { ChevronDown } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

// Native controls styled like Input: keyboard, screen readers and autofill work as the browser
// intends, and the dark color-scheme styles their pop-ups.

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      className={cn(
        'min-h-24 w-full rounded-xl border-2 border-input bg-background px-4 py-3 text-base text-foreground disabled:opacity-60',
        className,
      )}
      {...props}
    />
  );
}

export function NativeSelect({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <div className={cn('relative', className)}>
      <select
        className="h-[52px] w-full appearance-none rounded-xl border-2 border-input bg-background pr-11 pl-4 text-base text-foreground disabled:opacity-60"
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-4 size-5 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}

export function Checkbox({ className, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  return (
    <input
      type="checkbox"
      className={cn('size-5 shrink-0 accent-primary pointer-coarse:size-6', className)}
      {...props}
    />
  );
}
