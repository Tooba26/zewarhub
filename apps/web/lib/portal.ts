/**
 * Customers and sellers sign in through separate pages. They share one account system, so the
 * same email works in both, but each portal has its own wording and its own home after sign-in.
 */
export type Portal = 'customer' | 'seller';

export const PORTAL_HOME: Record<Portal, string> = { customer: '/account', seller: '/seller' };
export const SIGN_IN_PATH: Record<Portal, string> = {
  customer: '/sign-in',
  seller: '/sell/sign-in',
};
export const SIGN_UP_PATH: Record<Portal, string> = {
  customer: '/sign-up',
  seller: '/sell/sign-up',
};

/**
 * Where to return after confirming a new account. Confirming happens through an emailed link, so
 * the page the visitor started from is kept in this browser until they sign in.
 */
export const RETURN_KEY = 'zewar.return-to';

/** Reads `?portal=` on shared pages (two-step, verify, reset). Anything else means customer. */
export const parsePortal = (value: string | null | undefined): Portal =>
  value === 'seller' ? 'seller' : 'customer';

/** A shared page's path, keeping the portal so the person returns to the right sign-in. */
export const withPortal = (path: string, portal: Portal): string =>
  portal === 'seller' ? `${path}${path.includes('?') ? '&' : '?'}portal=seller` : path;
