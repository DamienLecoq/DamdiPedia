import { ChevronLeft, type LucideProps } from 'lucide-react';
import { createElement, type ReactNode } from 'react';
import { Link } from 'react-router';
import { spaceColorValue } from '@/lib/space-colors';
import { typeIcon } from '@/lib/type-icons';
import { cn } from '@/lib/utils';
import { leaveOnClick, useLeave } from '@/lib/way-back';
import { useOnline } from '@/pwa/online';
import { common } from '@/texts/common';
import { describeError } from '@/texts/errors';
import { Button } from './ui/button';

export function PageTitle({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <h1 className={cn('text-[34px] leading-tight font-extrabold tracking-[-0.3px]', className)}>
      {children}
    </h1>
  );
}

/** Leaves a screen for the one it belongs to. */
export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  const leave = useLeave();
  return (
    <Link
      to={to}
      onClick={(event) => leaveOnClick(event, () => leave(to))}
      className="-ml-1 inline-flex items-center gap-1 self-start text-[15px] font-extrabold text-muted-foreground hover:text-foreground"
    >
      <ChevronLeft aria-hidden="true" className="size-5" />
      {children}
    </Link>
  );
}

/** A problem, in amber: never red (P2). */
export function Problem({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-xl border-2 border-destructive-border bg-destructive-surface p-4 text-destructive"
    >
      <p>{children}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          {common.retry}
        </Button>
      )}
    </div>
  );
}

export function Loading({
  text = common.loading,
  className,
}: {
  text?: string;
  className?: string;
}) {
  // Without a network, what was never opened on this device cannot come (step 9).
  const online = useOnline();
  return (
    <p role="status" className={cn('text-muted-foreground', className)}>
      {online ? text : common.notOffline}
    </p>
  );
}

export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return <Problem onRetry={onRetry}>{describeError(error)}</Problem>;
}

export function Card({
  children,
  className,
  labelledBy,
}: {
  children: ReactNode;
  className?: string;
  labelledBy?: string;
}) {
  return (
    <section
      aria-labelledby={labelledBy}
      className={cn(
        'flex flex-col gap-4 rounded-2xl border-2 border-border bg-card p-7',
        className,
      )}
    >
      {children}
    </section>
  );
}

export function CardTitle({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="text-[22px] font-extrabold">
      {children}
    </h2>
  );
}

/** The icon of an entry type, from its lucide name. */
export function TypeIcon({ icon, ...props }: { icon: string | null } & LucideProps) {
  return createElement(typeIcon(icon), { 'aria-hidden': true, ...props });
}

export function SpaceDot({ color, size = 10 }: { color: string | null; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, backgroundColor: spaceColorValue(color) }}
    />
  );
}

export function FormField({
  label,
  htmlFor,
  hint,
  problem,
  children,
  className,
}: {
  label: ReactNode;
  htmlFor: string;
  hint?: ReactNode;
  problem?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <label htmlFor={htmlFor} className="text-[15px] font-extrabold text-sidebar-foreground">
        {label}
      </label>
      {children}
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      {problem && (
        <p
          id={`${htmlFor}-problem`}
          aria-live="polite"
          className="text-sm font-bold text-destructive"
        >
          {problem}
        </p>
      )}
    </div>
  );
}
