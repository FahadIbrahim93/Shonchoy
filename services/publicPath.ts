export type PublicPath = 'app' | 'privacy' | 'terms';

/** Normalize a browser pathname to the public SPA surface. */
export function resolvePublicPath(pathname: string): PublicPath {
  const trimmed = pathname.trim();
  const withoutQueryHash = trimmed.split(/[?#]/, 1)[0] ?? '/';
  const normalized = withoutQueryHash.replace(/\/+$/, '') || '/';
  switch (normalized) {
    case '/privacy':
      return 'privacy';
    case '/terms':
      return 'terms';
    default:
      return 'app';
  }
}
