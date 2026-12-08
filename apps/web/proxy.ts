import createIntlMiddleware from 'next-intl/middleware';
import { NextRequest, NextResponse } from 'next/server';
import { routing } from './i18n/routing';
import { buildCsp, isTryOnPath, permissionsPolicy } from './lib/csp';
import { apiTargetFor } from './lib/api-proxy';

const handleLocaleRouting = createIntlMiddleware(routing);

/**
 * Runs per request, so `API_INTERNAL_URL` is read at runtime. `next.config` rewrites are fixed at
 * build time, which would tie this image to one API address and stop independent deployment.
 *
 * This is routing only and not a security boundary. The API enforces all access control.
 */
export function proxy(request: NextRequest) {
  const apiTarget = apiTargetFor(request.nextUrl, process.env['API_INTERNAL_URL']);
  if (apiTarget) return NextResponse.rewrite(apiTarget);

  const tryOn = isTryOnPath(request.nextUrl.pathname);
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const csp = buildCsp(
    nonce,
    process.env.NODE_ENV === 'development',
    process.env['STORAGE_PUBLIC_ORIGIN'],
    Boolean(process.env['TURNSTILE_SITE_KEY']),
    tryOn,
  );

  // Next reads the nonce from this request header while rendering.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('content-security-policy', csp);
  // Lets server components send someone back to this page after signing in.
  requestHeaders.set('x-zewar-path', `${request.nextUrl.pathname}${request.nextUrl.search}`);

  const response = handleLocaleRouting(new NextRequest(request, { headers: requestHeaders }));
  response.headers.set('content-security-policy', csp);
  response.headers.set('permissions-policy', permissionsPolicy(tryOn));
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!_next/static|_next/image|favicon.ico|icon.svg|healthz|mediapipe/).*)',
      // Prefetches do not render a new document, so they need no nonce.
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
