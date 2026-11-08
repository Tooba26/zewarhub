# ADR 0003: Better Auth passes the M2 spike

Status: accepted, 2026-11-08.

## Context

The plan chose Better Auth 1.7 for authentication, on condition that a spike proved it could meet our requirements inside NestJS. The fallback was a small first-party implementation.

## Result

Every requirement was proven by integration tests against real PostgreSQL 18 and Valkey 9 (`apps/api/test/auth.int.spec.ts`).

| Requirement                       | Result | How                                                                                                                       |
| --------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| Served at `/v1/auth`              | Pass   | A Nest controller hands requests to `auth.handler`, so request IDs, logging and the route-access test all apply           |
| argon2id password hashing         | Pass   | `@node-rs/argon2` with OWASP settings (19 MiB, 2 passes, 1 lane)                                                          |
| Our own tables, UUIDv7 keys       | Pass   | Prisma models mapped to snake_case tables. PostgreSQL 18 generates `uuidv7()`                                             |
| Email verification before sign-in | Pass   | Emails go through the outbox, with links to the web app                                                                   |
| Encrypted TOTP secrets            | Pass   | Better Auth encrypts the secret and backup codes with XChaCha20-Poly1305, keyed from `BETTER_AUTH_SECRET`                 |
| 2FA before any session            | Pass   | Sign-in returns a challenge. No session cookie exists until the code is verified                                          |
| Rate limits in Valkey             | Pass   | A custom store with an atomic Lua counter, shared across API instances                                                    |
| Spoof-proof client IP             | Pass   | The API overwrites a private header with Express's `req.ip`, which honours `TRUST_PROXY_HOPS`                             |
| Per-account sign-in limit         | Pass   | 10 failures in 15 minutes per email, from any IP                                                                          |
| Audit hooks                       | Pass   | Sign-in, sign-up, sign-out, password and 2FA events, with outcome and IP. The app role cannot update or delete audit rows |
| OpenAPI                           | Pass   | Better Auth's schema is merged into ours under `/v1/auth`                                                                 |
| Consistent errors                 | Pass   | Better Auth's errors are converted to RFC 9457 problem documents                                                          |

## Gap found and closed

Better Auth checks the request origin only when a session cookie is present. A forged cross-site sign-in (login CSRF) would therefore be accepted. An `Origin` and `Sec-Fetch-Site` check now runs before every state-changing route, and a test covers sign-in.

## Consequences

- `BETTER_AUTH_SECRET` encrypts two-factor secrets. Losing it disables every enrolled authenticator, and rotating it needs a re-encryption step. The deployment guide must cover both.
- Better Auth's telemetry is turned off.
- Rate limits fail closed: if Valkey is down, sign-in is refused rather than unlimited.
