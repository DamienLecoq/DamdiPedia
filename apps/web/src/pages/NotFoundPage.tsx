import { Link } from 'react-router';
import { FullScreenMessage } from '../components/FullScreenMessage';

export function NotFoundPage() {
  return (
    <FullScreenMessage title="Page introuvable">
      <p className="text-muted-foreground">Cette adresse ne mène nulle part.</p>
      <Link to="/" className="font-extrabold text-info underline underline-offset-4">
        Revenir à Aujourd’hui
      </Link>
    </FullScreenMessage>
  );
}
