import { PROBLEM_CONTENT_TYPE } from '@zewarhub/contracts';
import type { NextFunction, Request, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Cross-site request forgery guard for every route. Browsers always send `Origin` on cross-site
 * requests that change state, so any other origin is refused. Requests without `Origin` come from
 * non-browser clients, which cannot carry a victim's cookies, and are allowed through.
 *
 * Better Auth checks origins only when a session cookie is present, which would leave sign-in
 * itself open to login CSRF. This closes that gap for all routes alike.
 */
export function originCheck(allowedOrigin: string) {
  const allowed = new URL(allowedOrigin).origin;
  return (req: Request, res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }
    const origin = req.headers.origin;
    const fetchSite = req.headers['sec-fetch-site'];
    const crossSite = fetchSite === 'cross-site';
    if ((origin !== undefined && origin !== allowed) || (origin === undefined && crossSite)) {
      res
        .status(403)
        .type(PROBLEM_CONTENT_TYPE)
        .send(
          JSON.stringify({
            type: 'about:blank',
            title: 'Not allowed',
            status: 403,
            code: 'FORBIDDEN',
            detail: 'Cross-site requests cannot change data.',
            instance: req.path,
          }),
        );
      return;
    }
    next();
  };
}
