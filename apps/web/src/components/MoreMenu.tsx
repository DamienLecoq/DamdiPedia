import { Ellipsis } from 'lucide-react';
import type { ReactNode } from 'react';
import { common } from '@/texts/common';
import { Button } from './ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu';

/** The "Plus" menu of a screen (P11): everything that is not the main action. */
export function MoreMenu({ children }: { children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="shrink-0">
          <Ellipsis aria-hidden="true" className="size-5" />
          {common.more}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}
