import { Navigate, Outlet, useLocation } from 'react-router';
import { FullScreenMessage } from '../components/FullScreenMessage';
import { common } from '../texts/common';
import { useAuth } from './auth-context';

export function RequireAuth() {
  const auth = useAuth();
  const location = useLocation();

  if (auth.status === 'loading') return <FullScreenMessage title={common.loading} />;
  if (auth.status === 'signed-out') {
    return (
      <Navigate
        to="/connexion"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }
  return <Outlet />;
}
