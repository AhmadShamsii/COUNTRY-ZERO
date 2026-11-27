import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthProvider';
import { Button, Card, PageSpinner } from '@/components/ui';

/**
 * Pages that need a player. Without a session a guest session is created automatically,
 * so nobody has to register to play. If guest sign-ins are disabled on the server, the
 * player is offered the sign-in page instead.
 */
export function RequireSession({ children }: { children: ReactNode }) {
  const { session, loading, ensureSession } = useAuth();
  const { t } = useTranslation();
  const loc = useLocation();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (loading || session) return;
    ensureSession().catch(() => setFailed(true));
  }, [loading, session, ensureSession]);
  if (session) return <>{children}</>;
  if (failed)
    return (
      <Card className="mx-auto max-w-md text-center" role="alert">
        <p>{t('guest.unavailable')}</p>
        <Link to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} className="mt-4 inline-block">
          <Button>{t('nav.login')}</Button>
        </Link>
      </Card>
    );
  return <PageSpinner />;
}

/** Pages that need a real (non-guest) account. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading, isGuest } = useAuth();
  const loc = useLocation();
  if (loading) return <PageSpinner />;
  if (!session || isGuest) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}

/** Pages for anyone already playing (guests included); without any session, the sign-in page. */
export function RequirePlayer({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <PageSpinner />;
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}

/** UI guard only. Every admin RPC and table is protected by the database as well. */
export function RequireAdmin({ children }: { children: ReactNode }) {
  const { session, loading, isAdmin, isGuest } = useAuth();
  const loc = useLocation();
  if (loading) return <PageSpinner />;
  if (!session || isGuest) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />;
  if (!isAdmin) return <Navigate to="/" replace state={{ forbidden: true }} />;
  return <>{children}</>;
}
