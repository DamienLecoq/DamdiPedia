import type { ReactNode } from 'react';

export function EmptyCard({ children }: { children: ReactNode }) {
  return (
    <section className="rounded-2xl border-2 border-border bg-card p-7 text-muted-foreground">
      {children}
    </section>
  );
}
