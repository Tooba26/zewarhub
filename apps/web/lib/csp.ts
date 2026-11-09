/** Cloudflare Turnstile, for the public report form, when a site key is configured. */
const TURNSTILE = 'https://challenges.cloudflare.com';

/** A per-request nonce allows only the scripts Next.js itself rendered into this response. */
export function buildCsp(
  nonce: string,
  isDevelopment: boolean,
  storageOrigin?: string,
  captcha = false,
): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      // React's development build needs eval for its debugging features.
      ...(isDevelopment ? ["'unsafe-eval'"] : []),
      ...(captcha ? [TURNSTILE] : []),
    ],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'"],
    'connect-src': [
      "'self'",
      ...(storageOrigin ? [new URL(storageOrigin).origin] : []),
      ...(isDevelopment ? ['ws:'] : []),
    ],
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
