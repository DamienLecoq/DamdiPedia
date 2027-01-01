import { ArrowLeft } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';
import { cn } from '@/lib/utils';
import { hasScreenBehind } from '@/lib/way-back';
import { navText } from '@/texts/app';
import { Button } from './ui/button';

/**
 * « Retour », always at the same place: the app installed on a computer has no such button of its
 * own, a phone has its gesture. With nothing behind (a page opened from a link), it leads to
 * « Aujourd’hui »; it rests once there.
 */
export function BackButton({ className }: { className?: string }) {
  const navigate = useNavigate();
  // What is behind changes with the screen: read again at each one.
  const home = useLocation().pathname === '/';
  const behind = hasScreenBehind();
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn('disabled:bg-transparent disabled:opacity-35 disabled:shadow-none', className)}
      aria-label={navText.back}
      title={navText.backTitle}
      disabled={home && !behind}
      onClick={() => void (behind ? navigate(-1) : navigate('/', { replace: true }))}
    >
      <ArrowLeft aria-hidden="true" className="size-6" />
    </Button>
  );
}
