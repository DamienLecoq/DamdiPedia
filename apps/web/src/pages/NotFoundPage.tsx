import { Link } from 'react-router';
import { FullScreenMessage } from '../components/FullScreenMessage';
import { notFoundText } from '../texts/app';

export function NotFoundPage() {
  return (
    <FullScreenMessage title={notFoundText.title}>
      <p className="text-muted-foreground">{notFoundText.body}</p>
      <Link to="/" className="font-extrabold text-info underline underline-offset-4">
        {notFoundText.back}
      </Link>
    </FullScreenMessage>
  );
}
