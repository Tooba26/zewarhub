# Feature status

What works today, updated at the end of each milestone.

- **Working:** works end to end with real components.
- **Verified with mock:** works end to end, but an external provider is simulated.
- **Pending:** not built yet.

## Foundation (M0)

| Feature                                                  | Status                           | Evidence                                                                                                  |
| -------------------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Monorepo with separately deployable web, API and worker  | Working                          | Separate images run in Compose                                                                            |
| Local stack: PostgreSQL, Valkey, SeaweedFS, Mailpit      | Working                          | `pnpm stack:up`                                                                                           |
| ClamAV container                                         | Pending                          | Defined but not exercised until M3                                                                        |
| Object storage buckets                                   | Working, not yet used by the app | Created by `seaweedfs-init`; the app uses them from M3                                                    |
| Environment validation, with production guard            | Working                          | Unit tests                                                                                                |
| Structured logging with secret redaction and request IDs | Working                          | Integration tests for request IDs                                                                         |
| RFC 9457 errors                                          | Working                          | Unit, integration and browser tests                                                                       |
| Deny-by-default route access                             | Working                          | Integration tests. Public routes are on a reviewed list                                                   |
| Versioned API with OpenAPI docs                          | Working                          | Integration tests. Closed in production mode                                                              |
| Health checks on web, API and worker                     | Working                          | Integration and browser tests; Compose health checks                                                      |
| Outbox, queue and worker pipeline                        | Working                          | Integration tests and `pnpm job:ping`                                                                     |
| Non-owner application database role                      | Working                          | Integration test                                                                                          |
| CI pipeline                                              | **Not yet run on GitHub**        | No remote exists. Locally: all check commands, secret scan and workflow lint pass                         |
| Web, API, worker and migrate images                      | Working                          | Rebuilt together; stack healthy, job ping and 8 browser tests pass; migrations apply to an empty database |
| `/api` errors when the API is down                       | Working                          | Fixed in M2: the web API client turns any non-JSON failure into a "service unavailable" problem           |

## Identity and access (M2)

| Feature                                                          | Status                                     | Evidence                                                                                                                                                         |
| ---------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-up with email verification                                  | Working                                    | Integration tests; browser test reads the link from Mailpit                                                                                                      |
| Sign-in, sign-out, sessions checked on every request             | Working                                    | Integration and browser tests                                                                                                                                    |
| Password reset by email, other sessions ended                    | Working                                    | Integration and browser tests                                                                                                                                    |
| argon2id password hashing                                        | Working                                    | Integration test checks the stored hash                                                                                                                          |
| Breached-password check                                          | **Verified with mock**                     | Development and tests use an offline list. The real Have I Been Pwned check is unit-tested against a fake service. It needs no key, but has not been called live |
| Two-step verification (TOTP and backup codes), encrypted secrets | Working                                    | Integration and browser tests, including the sign-in challenge                                                                                                   |
| Phone verification by text code                                  | **Verified with mock**                     | Texts go to Mailpit. No SMS provider exists yet, and one needs an account and API key                                                                            |
| Rate limits per IP and per account, in Valkey                    | Working                                    | Integration tests, including a forged client address                                                                                                             |
| Cross-site request protection, including sign-in                 | Working                                    | Integration test                                                                                                                                                 |
| Emails in English and Urdu                                       | Working                                    | Integration test reads the delivered mail                                                                                                                        |
| Audit log, append-only for the application                       | Working                                    | Integration test: the app role cannot update or delete                                                                                                           |
| Stores, role presets and permissions                             | Working                                    | Integration and browser tests                                                                                                                                    |
| Staff invitations                                                | Working                                    | Integration and browser tests, two accounts                                                                                                                      |
| Row-level security and cross-tenant protection                   | Working                                    | Every store route tested automatically; database-level proofs (ADR 0004)                                                                                         |
| Platform staff path, two-step verification required              | Working                                    | Integration test. There is no staff web interface until M4                                                                                                       |
| First admin by command line                                      | Working, not run against a real deployment | \`grant-platform-role\` script. No automated test calls the script itself                                                                                        |
| Log redaction of credentials                                     | Working                                    | Unit test                                                                                                                                                        |

## Storage and documents (M3)

| Feature                                                    | Status                  | Evidence                                                                                    |
| ---------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------- |
| Uploads straight to a quarantine bucket, with signed forms | Working                 | Integration and browser tests against real SeaweedFS                                        |
| Real type check from file contents                         | Working                 | Unit, integration and browser tests                                                         |
| Malware scanning with ClamAV                               | Working                 | Real ClamAV suite detects EICAR. Development and the main suites use an EICAR-only stand-in |
| Files stay pending when the scanner is down                | Working                 | Integration test                                                                            |
| Private storage, 60-second attachment-only links           | Working                 | Integration test, including expiry; browser download test                                   |
| Document access log, append-only                           | Working                 | Integration test                                                                            |
| Removing a document (red cross, with confirmation)         | Working                 | Integration and browser tests                                                               |
| Staff view of documents with a required reason             | Working                 | API only. The staff web interface arrives in M4                                             |
| Storage closed to unsigned requests                        | Working                 | Integration test                                                                            |
| Cleanup of abandoned uploads                               | **Pending**             | See ADR 0005                                                                                |
| Encryption at rest                                         | **Depends on provider** | Not available in local SeaweedFS                                                            |
| Gem-toned cards, collapsible side menu, count-up figures   | Working                 | Browser tests, including reduced motion                                                     |
| Forms safe before page scripts load                        | Working                 | Browser test with JavaScript off                                                            |

## Later milestones

| Milestone | Feature area                                                        | Status              |
| --------- | ------------------------------------------------------------------- | ------------------- |
| M1        | Design system, English and Urdu shell, design preview pages         | Approved 2026-11-08 |
| M2        | Accounts, 2FA, roles, row-level security, audit                     | Approved 2026-11-08 |
| M3        | Uploads and private documents                                       | Approved 2026-11-09 |
| M4        | Store application and admin review                                  | Pending             |
| M5        | Screening, risk scoring, reports, suspensions, appeals              | Pending             |
| M6        | Catalog for all three product types                                 | Pending             |
| M7        | Media pipeline, AI disclosure, CSV import                           | Pending             |
| M8        | Order model, analytics, exports                                     | Pending             |
| M9        | AI assistant and content suggestions                                | Pending             |
| M10       | Public store and product pages, trust score, enquiries, metal rates | Pending             |
| M11       | Hardening, restore drill, release rehearsal                         | Pending             |
