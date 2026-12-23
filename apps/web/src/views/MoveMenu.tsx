import { ArrowLeftRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { viewsText } from '@/texts/views';

export interface MoveChoice {
  key: string;
  label: string;
  onSelect: () => void;
  /** Starts a new part of the menu. */
  separated?: boolean;
}

/**
 * What the mouse does by dragging a card, from the keyboard: a "Déplacer" button that lists where
 * the card can go.
 */
export function MoveMenu({
  title,
  choices,
  className,
}: {
  title: string;
  choices: MoveChoice[];
  className?: string;
}) {
  if (choices.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          aria-label={viewsText.move(title)}
          className={cn('size-8 shrink-0 bg-card', className)}
        >
          <ArrowLeftRight aria-hidden="true" className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {choices.map((choice) => [
          choice.separated ? <DropdownMenuSeparator key={`${choice.key}-line`} /> : null,
          <DropdownMenuItem key={choice.key} onSelect={choice.onSelect}>
            {choice.label}
          </DropdownMenuItem>,
        ])}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
