import { router, type Href } from 'expo-router';

/**
 * Go back, or — when the screen was opened directly (deep link, browser refresh)
 * and there is no history — go to a sensible parent screen instead.
 */
export function goBackOr(fallback: Href) {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}

/** Only allow in-app paths as a post-login destination (no open redirects). */
export function safeNext(next: unknown): string | null {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') && !next.includes('://')
    ? next
    : null;
}

/**
 * `pathname` plus the query string, rebuilt from route params. `segments` are
 * the route's segments (from `useSegments`), used to skip dynamic path params
 * such as `[id]`, which are already part of the pathname.
 */
export function currentPath(
  pathname: string,
  params: Record<string, string | string[] | undefined>,
  segments: readonly string[] = [],
): string {
  const pathParams = new Set(
    segments.filter((s) => s.startsWith('[') && s.endsWith(']')).map((s) => s.replace(/^\[(\.\.\.)?|\]$/g, '')),
  );
  // Built by hand: React Native's URLSearchParams is only partly implemented.
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value == null || pathParams.has(key)) continue;
    for (const v of Array.isArray(value) ? value : [value]) parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(v)}`);
  }
  const qs = parts.join('&');
  return qs ? `${pathname}?${qs}` : pathname;
}
