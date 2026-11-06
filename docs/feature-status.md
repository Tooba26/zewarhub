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
| `/api` errors when the API is down                       | **Known gap**                    | Next returns a plain-text 500, not a problem document. To be handled in the M2 API client                 |

## Later milestones

| Milestone | Feature area                                                        | Status                                    |
| --------- | ------------------------------------------------------------------- | ----------------------------------------- |
| M1        | Design system, English and Urdu shell                               | Built, awaiting your approval of the look |
| M2        | Accounts, 2FA, roles, row-level security, audit                     | Pending                                   |
| M3        | Uploads and private documents                                       | Pending                                   |
| M4        | Store application and admin review                                  | Pending                                   |
| M5        | Screening, risk scoring, reports, suspensions, appeals              | Pending                                   |
| M6        | Catalog for all three product types                                 | Pending                                   |
| M7        | Media pipeline, AI disclosure, CSV import                           | Pending                                   |
| M8        | Order model, analytics, exports                                     | Pending                                   |
| M9        | AI assistant and content suggestions                                | Pending                                   |
| M10       | Public store and product pages, trust score, enquiries, metal rates | Pending                                   |
| M11       | Hardening, restore drill, release rehearsal                         | Pending                                   |
