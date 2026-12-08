/** Cloudflare Turnstile, for the public report form, when a site key is configured. */
const TURNSTILE = 'https://challenges.cloudflare.com';

/** The one page that may use the camera and run the face model. Always opened as a full page load. */
export const isTryOnPath = (pathname: string) => /^\/(en|ur)\/try-on\/?$/.test(pathname);

/**
 * The camera is off everywhere except the try-on page, where the picture stays in the browser.
 */
export const permissionsPolicy = (tryOn: boolean) =>
  `camera=(${tryOn ? 'self' : ''}), microphone=(), geolocation=()`;

/** A per-request nonce allows only the scripts Next.js itself rendered into this response. */
export function buildCsp(
  nonce: string,
  isDevelopment: boolean,
  storageOrigin?: string,
  captcha = false,
  tryOn = false,
): string {
  const storage = storageOrigin ? [new URL(storageOrigin).origin] : [];
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      // The try-on page compiles its face-landmark model, which is WebAssembly served from this
      // site. This allows WebAssembly only, not eval, and only on that page.
      ...(tryOn ? ["'wasm-unsafe-eval'"] : []),
      // React's development build needs eval for its debugging features.
      ...(isDevelopment ? ["'unsafe-eval'"] : []),
      ...(captcha ? [TURNSTILE] : []),
    ],
    'style-src': ["'self'", "'unsafe-inline'"],
    // Product photos and videos are shown through short-lived links to storage.
    'img-src': ["'self'", 'data:', 'blob:', ...storage],
    'media-src': ["'self'", ...storage],
    'font-src': ["'self'"],
    'connect-src': ["'self'", ...storage, ...(isDevelopment ? ['ws:'] : [])],
    'frame-src': captcha ? [TURNSTILE] : ["'none'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}
