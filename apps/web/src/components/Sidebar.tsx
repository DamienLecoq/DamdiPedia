import {
  BookOpen,
  CalendarDays,
  Menu,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  XIcon,
  type LucideIcon,
} from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { useSpaces } from '@/data/queries';
import { cn } from '@/lib/utils';
import { navText } from '@/texts/app';
import { common } from '@/texts/common';
import { openCapture } from '@/capture/open-capture';
import { BackButton } from './BackButton';
import { SpaceDot } from './common';
import { Logo } from './Logo';
import { NewSpaceDialog } from './NewSpaceDialog';
import {
  Dialog,
  DialogClose,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from './ui/dialog';

function navClass({ isActive }: { isActive: boolean }) {
  return cn(
    'flex min-h-11 min-w-0 items-center gap-3 rounded-xl px-3 text-[15px] font-extrabold text-sidebar-foreground',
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

function SpacesNav() {
  const spaces = useSpaces();
  const [creating, setCreating] = useState(false);
  const active = (spaces.data ?? []).filter((space) => space.archived_at === null);

  return (
    <div className="flex min-h-0 flex-col gap-1.5">
      <p className="px-3 text-xs font-extrabold tracking-[0.8px] text-muted-foreground uppercase">
        {navText.spaces}
      </p>
      {spaces.isError && (
        <button
          type="button"
          className="px-3 text-left text-sm font-bold text-destructive"
          onClick={() => void spaces.refetch()}
        >
          {common.retry}
        </button>
      )}
      {spaces.isSuccess && active.length === 0 && (
        <p className="px-3 text-sm text-muted-foreground">{navText.noSpace}</p>
      )}
      {active.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {active.map((space) => (
            <li key={space.id}>
              <NavLink to={`/espaces/${space.id}`} className={navClass}>
                <SpaceDot color={space.color} />
                <span className="truncate">{space.name}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        onClick={() => setCreating(true)}
        className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-extrabold text-muted-foreground hover:bg-secondary hover:text-sidebar-foreground"
      >
        <Plus aria-hidden="true" className="size-5" />
        {navText.newSpace}
      </button>
      <NewSpaceDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}

/**
 * The navigation itself: the sidebar on a wide screen, the menu on a phone. Its top stays while
 * the spaces scroll. `back`: with the arrow that goes back.
 */
function NavPanel({ back = false, className }: { back?: boolean; className?: string }) {
  return (
    <nav
      aria-label={navText.label}
      className={cn('flex flex-col gap-6 bg-sidebar py-6', className)}
    >
      <div className={cn('flex items-center gap-0.5', back ? 'px-1.5' : 'px-6')}>
        {back && <BackButton />}
        <Logo />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-3.5">
        <div className="flex flex-col gap-1">
          <NavItem to="/" end icon={Sun} label={navText.today} />
          <NavItem to="/journal" icon={BookOpen} label={navText.journal} />
          <NavItem to="/calendrier" icon={CalendarDays} label={navText.calendar} />
        </div>

        <SpacesNav />

        <div className="mt-auto flex flex-col gap-1">
          <NavLink to="/chercher" className={navClass}>
            <Search aria-hidden="true" className="size-5" />
            {navText.search}
            <kbd className="ml-auto rounded-md pointer-coarse:hidden border border-border-strong px-1.5 font-sans text-xs font-extrabold text-muted-foreground">
              {navText.searchShortcut}
            </kbd>
          </NavLink>
          <NavItem to="/corbeille" icon={Trash2} label={navText.trash} />
          <NavItem to="/reglages" icon={Settings} label={navText.settings} />
        </div>
      </div>
    </nav>
  );
}

export function Sidebar() {
  return (
    <NavPanel
      back
      className="sticky top-0 hidden h-screen w-[220px] shrink-0 border-r border-sidebar-border md:flex"
    />
  );
}

function barClass({ isActive }: { isActive: boolean }) {
  return cn(
    'flex h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-extrabold',
    isActive ? 'text-primary' : 'text-muted-foreground',
  );
}

function BarLink({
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
    <NavLink to={to} end={end} className={barClass}>
      <Icon aria-hidden="true" className="size-6" />
      {label}
    </NavLink>
  );
}

/**
 * On a phone (below 768 px), a bar at the bottom of the screen (spec 11), within reach of the
 * thumb: Aujourd’hui, Journal, a + in the middle that opens the capture, Chercher, and a menu
 * that slides the whole navigation in. In a narrow window of a computer, « Retour » beside it.
 */
export function BottomBar() {
  const location = useLocation();
  // The page the menu was opened on. Going anywhere else, by a link of the menu or after
  // creating a space from it, closes it; coming back later does not reopen it.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  if (openedOn !== null && openedOn !== location.key) setOpenedOn(null);

  return (
    <nav
      aria-label={navText.bar}
      className="fixed inset-x-0 bottom-0 z-40 flex items-center border-t border-sidebar-border bg-sidebar pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <BackButton className="ml-1.5 hidden pointer-fine:inline-flex" />
      <ul className="mx-auto grid w-full max-w-md grid-cols-5 items-center">
        <li>
          <BarLink to="/" end icon={Sun} label={navText.today} />
        </li>
        <li>
          <BarLink to="/journal" icon={BookOpen} label={navText.journal} />
        </li>
        <li className="flex justify-center">
          <button
            type="button"
            onClick={openCapture}
            className="flex size-14 -translate-y-2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_4px_0_var(--primary-shadow)] active:translate-y-[-4px] active:shadow-[0_2px_0_var(--primary-shadow)]"
          >
            <Plus aria-hidden="true" className="size-7" strokeWidth={2.75} />
            <span className="sr-only">{navText.capture}</span>
          </button>
        </li>
        <li>
          <BarLink to="/chercher" icon={Search} label={navText.search} />
        </li>
        <li>
          <Dialog
            open={openedOn !== null}
            onOpenChange={(open) => setOpenedOn(open ? location.key : null)}
          >
            <DialogTrigger className={barClass({ isActive: false })}>
              <Menu aria-hidden="true" className="size-6" />
              {navText.menu}
            </DialogTrigger>
            <DialogPortal>
              <DialogOverlay />
              <DialogPrimitive.Content
                aria-describedby={undefined}
                className="fixed inset-y-0 left-0 z-50 flex w-[260px] max-w-[85vw] border-r border-sidebar-border outline-none"
              >
                <DialogTitle className="sr-only">{navText.label}</DialogTitle>
                <NavPanel className="min-w-0 flex-1 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))]" />
                <DialogClose className="absolute top-[calc(1.25rem+env(safe-area-inset-top))] right-2 flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground">
                  <XIcon aria-hidden="true" className="size-5" />
                  <span className="sr-only">{common.close}</span>
                </DialogClose>
              </DialogPrimitive.Content>
            </DialogPortal>
          </Dialog>
        </li>
      </ul>
    </nav>
  );
}
