import { Redirect, useGlobalSearchParams, usePathname, useSegments } from 'expo-router';
import type { ComponentType } from 'react';

import { Loading } from '@/components/ui';
import { useAuth } from '@/context/auth';
import { currentPath } from '@/lib/nav';

/** The current path including its query string, for a post-login `next`. */
function useCurrentPath() {
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const segments = useSegments();
  return currentPath(pathname, params, segments);
}

/**
 * Wraps an admin-only screen that lives outside the (owner) tab group, so it is
 * safe to open directly (deep link, browser refresh) and closed to customers.
 */
export function withOwner<P extends object>(Screen: ComponentType<P>) {
  function Guarded(props: P) {
    const { loading, session, business } = useAuth();
    const next = useCurrentPath();
    // Keep the screen mounted during a background refresh once we know it's an admin.
    if (loading && !business) return <Loading />;
    if (!session) return <Redirect href={{ pathname: '/login', params: { next } }} />;
    if (!business) return <Redirect href="/" />;
    return <Screen {...props} />;
  }
  Guarded.displayName = `withOwner(${Screen.displayName ?? Screen.name})`;
  return Guarded;
}

/** Wraps a screen that needs any signed-in account (customer or admin). */
export function withAccount<P extends object>(Screen: ComponentType<P>) {
  function Guarded(props: P) {
    const { loading, session } = useAuth();
    const next = useCurrentPath();
    if (loading && !session) return <Loading />;
    if (!session) return <Redirect href={{ pathname: '/login', params: { next } }} />;
    return <Screen {...props} />;
  }
  Guarded.displayName = `withAccount(${Screen.displayName ?? Screen.name})`;
  return Guarded;
}
