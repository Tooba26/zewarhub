# Security review (M11)

**Date:** 2026-11-18. **Scope:** the whole Phase 1 codebase as of M10b, the database schema and its roles, the Compose deployment and the CI pipeline. **Method:** a code and configuration review against the plan's security requirements (section 5) and common web risks, with the findings that can be checked automatically turned into tests (`apps/api/test/security.int.spec.ts`).

This is an internal review. A launch of a marketplace that handles identity documents should also have an independent penetration test; see "Before launch" below.

## Summary

No critical or high-severity issues were found. Two issues introduced in M10b were found and fixed in this milestone, and the remaining items are recommendations for launch.

| #   | Finding                                                                                                                                                                                       | Severity | Status                                                                                                                                                       |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Public page reads had no per-address limit, so one client could drive unbounded database reads and link signing                                                                               | Medium   | **Fixed:** 240 reads a minute per address; a visitor over the limit sees a calm notice, not an error                                                         |
| 2   | Server-rendered public pages called the API from the web server's own address and browser string, so every visitor shared one rate-limit budget and all views in a day counted as one visitor | Medium   | **Fixed:** the web app forwards the visitor's address (the last one its front proxy appended) and browser string; checked by hand and by the load smoke test |
| 3   | Without a proxy in front of the web app, a visitor can choose the forwarded address for server-rendered pages and so spread requests over invented addresses                                  | Low      | **Deployment requirement:** production must put a proxy or load balancer in front of the web app that sets `X-Forwarded-For` (see the deployment guide)      |
| 4   | Media is served through short-lived signed links from the private bucket; a link copied within its window works for anyone                                                                    | Info     | Accepted: only re-encoded, metadata-free files are ever signed, and identity documents always download with a one-to-two-minute link                         |

## What was checked

**Authentication.** Better Auth with Argon2 hashes, breached-password checks (Have I Been Pwned in production), email verification, two-step verification required for staff, rate limits that fail closed, sessions in HTTP-only `SameSite=Lax` cookies that are `Secure` in production. State-changing requests must come from the web origin.

**Authorisation.** A deny-by-default guard: every route declares public, signed-in, a store permission or a platform role, and `route-access.int.spec.ts` fails if any route does not or if a new public route appears without review (M10b added four, reviewed here). Staff routes answer 404 to anyone without the role. Store roles are presets over a permission list.

**Tenant isolation.** Three layers (ADR 0004): store routes, store-scoped data access, and PostgreSQL row-level security. The new test proves that every table holding a `store_id` has row-level security with policies, that only the listed identity and system tables have none, and that the application role is not a superuser, cannot bypass row-level security and owns no tables. Background jobs run in the scope of the store they act for; cross-store reads go through the audited platform path.

**Append-only records.** The application role cannot update or delete the audit log, metal rates, price calculations or AI usage, and cannot delete AI disputes, report exports or enquiries. Checked by the new test and by the restore drill on the restored copy.

**Injection.** All database access is through Prisma's parameterised queries; no `$queryRawUnsafe`, `$executeRawUnsafe` or `Prisma.raw` is used. ffmpeg is called with argument arrays, never a shell. CSV exports escape spreadsheet formulas. The web app renders no raw HTML.

**Server-side request forgery.** Outbound requests to seller-supplied domains (`safe-fetch.ts`) check every resolved address, on every redirect, against loopback, private, link-local, carrier-grade NAT, multicast, reserved and IPv4-mapped ranges, with a timeout and a size cap.

**Uploads.** Files go straight to a quarantine bucket with storage-enforced size and type, then are checked for size, malware (ClamAV, required in production) and real type from their first bytes. Only re-encoded images and videos are ever shown; re-encoding drops EXIF, GPS, XMP, Content Credentials and trailing data.

**Sensitive data.** CNIC and NTN are encrypted with AES-256-GCM with key versions, and matched by keyed blind index. Logs redact secrets, cookies and authorisation headers. Report and enquiry senders are kept only as keyed hashes of their addresses. Enquiry emails name the product but not the customer's details.

**Browser.** A per-request nonce-based Content Security Policy on the web app, which allows storage only for images, media and uploads and Turnstile only when configured; the API sends `default-src 'none'`, `nosniff` and no `X-Powered-By`.

**AI features.** The assistant has only read-only tools, takes the store from the session, refuses extra inputs such as a store ID, treats seller text as data, and every figure in its answers is checked (ADR 0011). Production refuses the mock provider and the mock CAPTCHA, AI-media detector and website checks.

**Dependencies and secrets.** `pnpm audit --prod --audit-level high` reports no known vulnerabilities and runs in CI with secret scanning. Production refuses development placeholders in secrets.

## Before launch

1. **An independent penetration test**, including the application flow, document access and staff tools.
2. **A proxy or load balancer in front of the web app** that sets `X-Forwarded-For`, with `TRUST_PROXY_HOPS` set as the deployment guide describes (finding 3).
3. **Real providers:** Turnstile keys, an SMS provider for phone verification, Have I Been Pwned, and live website checks, all refused as mocks in production already.
4. **Legal review** of retention periods for identity documents and of DPMS and AML duties (plan section 13).
