import type { View, ViewLayout } from '@damdipedia/shared';
import { Kanban, LayoutGrid, Table2, Trophy, type LucideIcon } from 'lucide-react';

export const LAYOUT_ICONS: Record<ViewLayout, LucideIcon> = {
  table: Table2,
  gallery: LayoutGrid,
  board: Kanban,
  tierlist: Trophy,
};

/** The layout a view is shown with: one the app does not know yet is shown as a table. */
export function layoutOf(view: Pick<View, 'layout'> | null): ViewLayout {
  const layout = view?.layout;
  return layout === 'gallery' || layout === 'board' || layout === 'tierlist' ? layout : 'table';
}
