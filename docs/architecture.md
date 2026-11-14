# Architecture

This describes what exists today. The target design is in the [plan](PHASE-1-PLAN.md), and decisions are recorded in [ADRs](adr/).

## Processes

| Process | Code                               | Responsibility                       | Scales                |
| ------- | ---------------------------------- | ------------------------------------ | --------------------- |
| Web     | `apps/web`                         | Pages and same-origin `/api` routing | Independently         |
| API     | `apps/api/src/main.ts`             | Versioned REST API                   | Independently         |
| Worker  | `apps/api/src/worker.ts`           | Outbox relay and queue consumers     | Independently         |
| Migrate | `apps/api` image, `migrate` target | Applies migrations, then exits       | Runs once per release |

The API and worker build into one image and differ only in their start command.

## Request path

1. The browser calls `/api/v1/...` on the web origin.
2. `apps/web/proxy.ts` forwards it to `API_INTERNAL_URL`, which is read per request. One web image can therefore target any API, and the browser needs no CORS.
3. Each API request then passes through:
   - **Helmet:** security headers.
   - **Pino:** logging, with secrets redacted and a request ID assigned.
   - **`DenyByDefaultGuard`:** refuses any route without an access declaration.
   - **`StandardSchemaValidationPipe`:** validates input against shared Zod schemas.
   - **`ProblemFilter`:** turns every failure into an RFC 9457 document, and hides internal error text.

`proxy.ts` handles routing only. **All access control lives in the API.**

## Background jobs

```mermaid
sequenceDiagram
  participant S as Business service
  participant DB as PostgreSQL
  participant R as Outbox relay (worker)
  participant Q as Valkey / BullMQ
  participant H as Job handler (worker)
  S->>DB: Change + outbox row, same transaction
  R->>DB: Read unpublished (FOR UPDATE SKIP LOCKED)
  R->>Q: Add job, with event ID as job ID
  R->>DB: Mark published
  Q->>H: Deliver (retries with backoff)
  H->>DB: Effects + processed_events row, same transaction
```

- **Nothing is lost:** a job exists only if the change committed. If the queue is down, the event stays in the table and retries with backoff.
- **Delivery is at-least-once:** a crash can publish an event twice, so handlers record their work in `processed_events`. New handlers must follow `SystemPingProcessor`.
- **Failed jobs:** retried 5 times with exponential backoff, then kept for 14 days for inspection.

To add a job, define its type, queue and payload in `packages/contracts/src/jobs.ts`, write the event with `OutboxService.enqueue(tx, ...)`, and add a processor to `WorkerModule`.

## Database access

There are two roles:

| Role          | Used by         | Rights                                               |
| ------------- | --------------- | ---------------------------------------------------- |
| `zewar_owner` | Migrations only | Owns the schema                                      |
| `zewar_app`   | API and worker  | Read and write data. Not a superuser, no `BYPASSRLS` |

This is what will let row-level security apply to the running app from M2. A test asserts these properties of `zewar_app`.

## Store status workflow

A store's status changes only through `StoreWorkflow.change()`, which accepts nothing but a `HumanActor`: an owner, reviewer or admin, by user ID. There is no system actor, so screening and risk scores (M5) can inform people but never change a status.

The database enforces the same rule. A trigger on `stores` refuses any status change that is not in the plan's transition table, or that has no `store_status_events` row naming a person written in the same transaction (matched by transaction ID). The trigger holds even for the table owner.

Each change writes the event, updates the status only if it is still the one read (so two reviewers cannot both claim a case), writes the audit log, and puts the owner's email on the outbox, all in one transaction.

## Screening

Screening runs in the worker after every submission (a `store.screen` outbox event), when a seller proves their domain while under review, and when staff ask. It gathers what the store shares with other stores, checks a submitted website, and writes a new, versioned risk assessment with reasons and evidence. It reads across stores through `TenantDb.system()`, which is audited.

It cannot change a status. It has no access to the workflow: a lint rule forbids importing from the applications module, a test checks the same, and the database trigger refuses status changes without a person. Website checks run outside transactions, and every outbound connection is checked against private and metadata address ranges after DNS resolution, on each redirect.

## Catalog

Products belong to one store and have exactly one type. Every child row (variants, details, stock, collection links) repeats the store ID and is tied to its parent by a composite foreign key, so rows cannot cross stores even through a bug. Row-level security applies to all of them.

The stock ledger is the source of truth: a database trigger refuses any change to a stock level that lacks a matching ledger entry in the same transaction, and the ledger cannot be edited. Low-stock alerts go through the outbox to the notifications queue.

## Product media

```mermaid
flowchart LR
  B[Browser] -- signed form --> Q[(Quarantine bucket)]
  B -- complete --> A[API] -- media.uploaded --> W[Worker]
  W -- read --> Q
  W --> C{Size, ClamAV,<br/>real type}
  C -- refused --> X[Rejected, file deleted]
  C -- passed --> S[AI signals from<br/>original metadata]
  S --> R[Re-encode: sharp WebP<br/>or ffmpeg MP4 + poster]
  R --> P[(Private bucket)]
  R --> D[(Ready + renditions,<br/>signals, fingerprint,<br/>dispute if mismatch)]
```

Only the re-encoded files are ever shown, through short-lived signed links. The media queue has one worker that handles both verification documents and product media. A signal that suggests more AI than the seller declared opens a dispute for staff; it never blocks publishing. See ADR 0009.

CSV imports are checked in full and stored row by row before anything is created. Saving creates one product per transaction and marks its rows, so it can be repeated safely.

## Orders and analytics

```mermaid
flowchart LR
  O[(Store orders, items,<br/>refunds, demand events)] -- rebuild a day range in SQL --> R[(Daily rollups per store,<br/>source and local day)]
  R --> D[Dashboard]
  R --> P[PDF and daily CSV]
  O -- keyset batches --> C[Orders CSV] -- 5 MB parts --> S[(Private bucket)]
  P --> S
```

Reports read the daily rollups, never the order rows, so a dashboard costs one row per day. Rollups are rebuilt in PostgreSQL for a range of days; the demo seed rebuilds after it writes. Every row carries `SEED` or `CHECKOUT`, and a report reads one or the other. Exports run on the `reports` queue, are streamed to storage, then expire. See ADR 0010.

## AI features

```mermaid
flowchart LR
  P[Page] -- question --> A[API: limit, record] -- ai.reply --> W[Worker]
  W -- system prompt + tools --> M{{Model via provider port<br/>Claude or mock}}
  M -- tool call --> T[Read-only tools<br/>in the store's RLS scope]
  T -- JSON + facts --> M
  M -- answer --> C{Every number in<br/>the tool results?}
  C -- yes --> S[(Answer, facts, trace)]
  C -- no, once --> M
  C -- no, twice --> F[Notice + real figures] --> S
```

The model never sees a store ID it could change: the worker runs every tool in the store of the job. Answers that fail the number check are rewritten once, then replaced by the figures. The forecast is a method in code. Every model call is recorded with its tokens and cost. See ADR 0011.

## Trust and pricing

Formula prices are owned by the server: a variant with a pricing rule is recalculated whenever its product is saved, when its rule changes, and in the background when a new rate arrives, one store at a time. Each change of outcome is stored in `price_calculations`. An hourly job freezes prices on out-of-date rates and tells each store once; another refreshes trust scores in batches. See ADR 0012.

## Public pages and demand

Public pages read one store at a time, in its own row-level-security scope, and show only approved stores and published products. A product view bumps a counter in Valkey (once per visitor per day); every five minutes the worker moves the counts into `demand_events` in one transaction and rebuilds only the daily totals it touched. See ADR 0013.

## Health checks

| Endpoint                               | Meaning            | Depends on         |
| -------------------------------------- | ------------------ | ------------------ |
| API `/health/live`                     | Process is running | Nothing            |
| API `/health/ready`                    | Can serve traffic  | PostgreSQL, Valkey |
| Worker `/health/live`, `/health/ready` | Same, on port 4001 | Same               |
| Web `/healthz`                         | Process is running | Nothing            |

Liveness deliberately ignores dependencies, as restarting the app can't fix a database outage. Public responses report only up or down; the cause goes to the logs.

## Access rule

Every API route declares one of `@Public()`, `@Authenticated()`, `@RequirePermission()` or `@RequirePlatformRole()`. Otherwise it returns 401, and `test/route-access.int.spec.ts` fails. That test also compares all public routes against a reviewed list, so making a route public is always a visible change.

Store data has three independent layers of isolation: the route guard, `TenantDb` scoping, and PostgreSQL row-level security. See [ADR 0004](adr/0004-m2-tenant-isolation.md). Authentication uses Better Auth with our own tables. See [ADR 0003](adr/0003-m2-better-auth-spike.md).

## Errors

Every error is `application/problem+json` as defined by `problemDetailsSchema` in `packages/contracts`. Clients should use the stable `code` field, not the message. Throw `AppException` for a deliberate error message to users; any other message is withheld.
