import { All, Controller, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { PROBLEM_CONTENT_TYPE } from '@zewarhub/contracts';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request, Response } from 'express';
import { Public } from './access.decorators.js';
import { AUTH_BASE_PATH, CLIENT_IP_HEADER, type Auth } from './auth.js';
import { toAuthProblem } from './auth-http.js';
import { InjectAuth } from './auth.tokens.js';

/**
 * Hands `/v1/auth/*` to Better Auth. Better Auth enforces its own rules for each endpoint (sessions,
 * origin checks and rate limits), so the route is public at this layer. Its endpoints are listed
 * in the OpenAPI document from Better Auth's own schema.
 */
@ApiExcludeController()
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(@InjectAuth() private readonly auth: Auth) {}

  @Public()
  @All('*path')
  async handle(@Req() req: Request, @Res() res: Response): Promise<void> {
    const headers = fromNodeHeaders(req.headers);
    // Overwrites any client-supplied value. `req.ip` honours TRUST_PROXY_HOPS.
    headers.set(CLIENT_IP_HEADER, req.ip ?? '');
    headers.delete('content-length');

    const hasBody = req.method !== 'GET' && req.method !== 'HEAD' && req.body !== undefined;
    const url = new URL(req.originalUrl, `http://${req.headers.host ?? 'localhost'}`);
    const response = await this.auth.handler(
      new Request(url, {
        method: req.method,
        headers,
        ...(hasBody ? { body: JSON.stringify(req.body) } : {}),
      }),
    );

    for (const cookie of response.headers.getSetCookie()) res.append('set-cookie', cookie);
    response.headers.forEach((value, name) => {
      if (name !== 'set-cookie' && name !== 'content-length') res.setHeader(name, value);
    });
    res.setHeader('cache-control', 'no-store');

    if (response.status >= 400) {
      let body: unknown = {};
      try {
        body = JSON.parse(await response.text());
      } catch {
        // Not JSON. The problem document is built from the status alone.
      }
      const requestId = typeof req.id === 'string' ? req.id : undefined;
      res
        .status(response.status)
        .type(PROBLEM_CONTENT_TYPE)
        .send(
          JSON.stringify(
            toAuthProblem(
              response.status,
              body,
              `${AUTH_BASE_PATH}${req.path.slice(AUTH_BASE_PATH.length)}`,
              requestId,
            ),
          ),
        );
      return;
    }
    res.status(response.status).send(Buffer.from(await response.arrayBuffer()));
  }
}
