# ADR 0007: Screening, reports and appeals (M5)

**Status:** Proposed with M5, 2026-11-09

## Context

The plan (section 6) asks for duplicate detection, website checks, image fingerprints and risk reasons that order the review queue, plus public reports, suspensions and appeals (P2). Risk scoring must never approve, reject or suspend a store, and must be enforced structurally.

## Decisions

1. **Screening only writes assessments.** It runs in the worker (a `store.screen` event after submission, after a domain is proven while under review, or on staff request) and writes a new `risk_assessments` version with its `risk_reasons`. Assessments are append-only for the application role.
2. **Three locks against auto-decisions.** A lint rule stops `screening/` importing from `applications/`. A unit test checks the same by reading the files. An integration test screens a store at the maximum score and asserts its status and status events did not change. The M4 trigger already refuses status changes without a person.
3. **Cross-store reads through an audited system path.** `TenantDb.system()` turns on platform access for background jobs, with an audit entry naming the job. Findings, fingerprints and reports are readable only with platform access, so no seller can see them, even through a missed check in the API.
4. **Matching.** Document files by SHA-256; identity photos by a 64-bit difference hash (dHash), matching at 8 bits or fewer apart (unrelated pictures differ by about 32); CNIC and NTN by blind index; phones, email, domain, Instagram and name after normalising. Matches record the other store's ID, name, status and the kinds shared, never its raw values.
5. **A person's own stores.** One owner may run up to three stores, which naturally share a CNIC and phone. Those matches are shown but score nothing, except that being linked to one's own rejected or suspended store counts.
6. **Website checks.** HTTPS validity, domain age through RDAP (IANA bootstrap), and ownership proof by a DNS TXT record at `_zewarhub.<domain>` or a well-known file. `.pk` is not in the RDAP bootstrap, so its age is "unknown" with a lookup link, scoring nothing. Every outbound connection resolves DNS first and refuses private, loopback, link-local, carrier-grade NAT and metadata addresses, again on each redirect, with HTTPS only, a 5-second timeout and a 256 KB limit. Development and tests use rule-based fixtures (`WEBSITE_CHECKS=fixtures`), which production refuses.
7. **Reports are intake only.** Public reports need a CAPTCHA (Turnstile in production, a check box in development) and are limited to five an hour per address, keyed by a blind index of the address rather than the address itself. Reporters cannot read reports back, so the intake writes without returning the row. Suspending can cite a report, which closes it as actioned.
8. **Appeals.** One per decision event, by the owner, against a rejection or suspension. Only admins decide. Granting reopens the review through the normal workflow with the admin as the person acting, and lifts any suspension.

## Consequences

- Website checks and Turnstile are built but only "verified with mock" until they run against real sites and keys.
- A new store matching an older one updates only the new store's assessment. Staff can re-run screening on the older one.
- IBAN matching and product image matching have rules but no data until M9 and M7.
