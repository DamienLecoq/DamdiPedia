import { Navigate, Outlet, useLocation } from 'react-router';
import { FullScreenMessage } from '../components/FullScreenMessage';
import { useAuth } from './auth-context';

export function RequireAuth() {
  const auth = useAuth();
  const location = useLocation();

  if (auth.status === 'loading') return <FullScreenMessage title="Chargement…" />;
  if (auth.status === 'signed-out') {
    return <Navigate to="/connexion" replace state={{ from: location.pathname }} />;
  }
  return <Outlet />;
}
