import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider';
import { PageSpinner } from '@/components/ui';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <PageSpinner />;
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}

/** UI guard only. Every admin RPC and table is protected by the database as well. */
export function RequireAdmin({ children }: { children: ReactNode }) {
  const { session, loading, isAdmin } = useAuth();
  const loc = useLocation();
  if (loading) return <PageSpinner />;
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />;
  if (!isAdmin) return <Navigate to="/" replace state={{ forbidden: true }} />;
  return <>{children}</>;
}
