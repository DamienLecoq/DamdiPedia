import { BookOpen, Search, Settings, Sun, type LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router';
import { cn } from '@/lib/utils';
import { Logo } from './Logo';

function navClass({ isActive }: { isActive: boolean }) {
  return cn(
    'flex min-h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-extrabold text-sidebar-foreground',
    isActive ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'hover:bg-secondary',
  );
}

function NavItem({
  to,
  icon: Icon,
  label,
  end,
}: {
  to: string;
  icon: LucideIcon;
  label: string;
  end?: boolean;
}) {
  return (
    <NavLink to={to} end={end} className={navClass}>
      <Icon aria-hidden="true" className="size-5" />
      {label}
    </NavLink>
  );
}

export function Sidebar() {
  return (
    <nav
      aria-label="Navigation principale"
      className="flex w-[220px] shrink-0 flex-col gap-6 border-r border-sidebar-border bg-sidebar px-3.5 py-6"
    >
      <div className="px-2.5">
        <Logo />
      </div>

      <div className="flex flex-col gap-1">
        <NavItem to="/" end icon={Sun} label="Aujourd’hui" />
        <NavItem to="/journal" icon={BookOpen} label="Journal" />
      </div>

      <div className="flex flex-col gap-1.5">
        <p className="px-3 text-xs font-extrabold tracking-[0.8px] text-muted-foreground uppercase">
          Espaces
        </p>
        <p className="px-3 text-sm text-muted-foreground">Aucun espace pour l’instant.</p>
      </div>

      <div className="mt-auto flex flex-col gap-1">
        <NavLink to="/chercher" className={navClass}>
          <Search aria-hidden="true" className="size-5" />
          Chercher
          <kbd className="ml-auto rounded-md border border-border-strong px-1.5 font-sans text-xs font-extrabold text-muted-foreground">
            Ctrl K
          </kbd>
        </NavLink>
        <NavItem to="/reglages" icon={Settings} label="Réglages" />
      </div>
    </nav>
  );
}
