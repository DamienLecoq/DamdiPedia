import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      className={cn(
        'h-[52px] w-full rounded-xl border-2 border-input bg-background px-4 text-base text-foreground disabled:opacity-60',
        className,
      )}
      {...props}
    />
  );
}
