import { VIEW_LAYOUTS, type View, type ViewLayout } from '@damdipedia/shared';
import {
  CalendarDays,
  GitCommitVertical,
  Kanban,
  LayoutGrid,
  Table2,
  Trophy,
  type LucideIcon,
} from 'lucide-react';

export const LAYOUT_ICONS: Record<ViewLayout, LucideIcon> = {
  table: Table2,
  gallery: LayoutGrid,
  board: Kanban,
  tierlist: Trophy,
  timeline: GitCommitVertical,
  calendar: CalendarDays,
};

/** The layout a view is shown with: one the app does not know yet is shown as a table. */
export function layoutOf(view: Pick<View, 'layout'> | null): ViewLayout {
  const layout = view?.layout;
  return VIEW_LAYOUTS.find((known) => known === layout) ?? 'table';
}
