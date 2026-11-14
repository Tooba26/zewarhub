# Deployment

The app runs on any host that can run containers, with PostgreSQL, a Redis-compatible store and S3-compatible storage. No part of it depends on a specific cloud.

This document grows with each milestone. M11 includes a full deployment rehearsal from a clean checkout. **The backup and restore steps below have not been rehearsed yet; that also happens in M11.**

## Images

```sh
docker build -f infra/docker/api.Dockerfile --target runtime -t zewarhub-api .
docker build -f infra/docker/api.Dockerfile --target migrate -t zewarhub-migrate .
docker build -f infra/docker/web.Dockerfile -t zewarhub-web .
```

| Image                   | Start command            | Port | Health check    |
| ----------------------- | ------------------------ | ---- | --------------- |
| `zewarhub-api`          | Default                  | 4000 | `/health/ready` |
| `zewarhub-api` (worker) | `node dist/worker.js`    | 4001 | `/health/ready` |
| `zewarhub-web`          | Default                  | 3000 | `/healthz`      |
| `zewarhub-migrate`      | Default; exits when done | None | Exit code       |

## Configuration

`.env.example` lists every variable. Set these through your platform's secret manager, never in the image.

| Variable                 | Used by      | Notes                                                                                                           |
| ------------------------ | ------------ | --------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`               | API, worker  | Must be `production`. This disables API docs and rejects placeholder secrets                                    |
| `DATABASE_URL`           | API, worker  | `zewar_app` role only                                                                                           |
| `DATABASE_MIGRATION_URL` | Migrate only | Owner role. **Never give it to the API or worker**                                                              |
| `VALKEY_URL`             | API, worker  | Use `rediss://` across networks                                                                                 |
| `TRUST_PROXY_HOPS`       | API          | Exact number of proxies in front of the API. Rate limits depend on it                                           |
| `RELEASE`                | API, worker  | Git commit or version, shown in logs                                                                            |
| `API_INTERNAL_URL`       | Web          | Private address of the API                                                                                      |
| `BETTER_AUTH_SECRET`     | API          | At least 32 random characters, for example `openssl rand -base64 48`. See below                                 |
| `WEB_ORIGIN`             | API          | Public web address, such as `https://zewarhub.pk`. Email links point here, and only this origin may change data |
| `SMTP_URL`               | API, worker  | Any SMTP provider, as `smtps://user:password@host:465`                                                          |
| `EMAIL_FROM`             | Worker       | Sender address, on a domain with SPF, DKIM and DMARC set up                                                     |
| `SMS_PROVIDER`           | API          | `none` in production until an SMS provider is integrated. Phone verification is then unavailable                |
| `PASSWORD_BREACH_CHECK`  | API          | Must be `hibp`. Needs outbound HTTPS to `api.pwnedpasswords.com`. Only a 5-character hash prefix is sent        |
| `AUTH_RATE_LIMIT`        | API          | Leave unset. Production refuses `off`                                                                           |
| `FIELD_ENCRYPTION_KEYS`  | API          | `1:<base64 32 bytes>`, for example `1:$(openssl rand -base64 32)`. See "Field encryption keys" below            |
| `WEBSITE_CHECKS`         | API, worker  | Must be `live`. Needs outbound HTTPS and DNS. Production refuses `fixtures`                                     |
| `CAPTCHA_PROVIDER`       | API          | Must be `turnstile`, with `TURNSTILE_SECRET_KEY`. Production refuses `mock`                                     |
| `TURNSTILE_SECRET_KEY`   | API          | From the Cloudflare Turnstile dashboard                                                                         |
| `TURNSTILE_SITE_KEY`     | Web          | The matching public site key. The report form then loads Turnstile, and the page policy allows it               |
| `BLIND_INDEX_KEY`        | API          | Base64, at least 32 bytes, for example `openssl rand -base64 32`. Never rotate it casually: see below           |

| `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | API, worker | Any S3-compatible provider. Use a key limited to the three buckets |
| `S3_PUBLIC_ENDPOINT` | API | The storage address browsers use, if different from `S3_ENDPOINT` |
| `S3_BUCKET_PRIVATE`, `S3_BUCKET_QUARANTINE`, `S3_BUCKET_PUBLIC` | API, worker | See "Storage" below |
| `MALWARE_SCANNER` | Worker | Must be `clamd`. Production refuses `eicar-only` |
| `CLAMD_HOST`, `CLAMD_PORT` | Worker | The ClamAV daemon |
| `DOCUMENT_LINK_SECONDS` | API | How long a document download link works. Default 60 |
| `REPORT_EXPORT_TTL_HOURS` | API, worker | How long report exports can be downloaded before they are deleted. Default 72 |
| `AI_PROVIDER` | API, worker | `anthropic` (needs `ANTHROPIC_API_KEY`) or `none` to switch AI off. Production refuses `mock` |
| `ANTHROPIC_API_KEY` | Worker | From the Claude Console. The API never calls the model |
| `AI_MODEL`, `AI_EFFORT` | Worker | Default `claude-opus-5-5` and `medium`. Higher effort costs more tokens |
| `AI_DAILY_REQUESTS` | API | Questions, summaries and suggestions per store per day. Default 40 |
| `STORAGE_PUBLIC_ORIGIN` | Web | The storage origin, allowed in the page's connection policy for uploads |

### Storage

- **Private and quarantine buckets** must block all public access. Turn on server-side encryption.
- **Quarantine** needs CORS for `POST` from `WEB_ORIGIN` only. Add a lifecycle rule to delete objects older than one day, as a backstop for abandoned uploads.
- **The public bucket** is used from M7, for product images.
- **The storage key** should be allowed only these three buckets.

### Malware scanning

Run ClamAV's daemon next to the worker, with 2 GB of memory. Signature updates (`freshclam`) must stay on in production. The image starts them unless `CLAMAV_NO_FRESHCLAMD` is set, which is only for tests. If the daemon is down, uploads wait as "checking" and are never passed. Alert on files that stay in that state for more than 15 minutes.

### The auth secret

`BETTER_AUTH_SECRET` signs sessions and encrypts every two-factor secret.

- **If it is lost,** every enrolled authenticator stops working, and all users must be signed out. Keep it in your secret manager, with a backup that is separate from the database backups.
- **If it leaks,** rotate it. That signs everyone out, and two-factor secrets must be re-encrypted, or users re-enrol. Plan this before launch.

### Field encryption keys

`FIELD_ENCRYPTION_KEYS` encrypts CNIC and NTN numbers with AES-256-GCM. Each value records the key version that sealed it.

- **To rotate,** add a new pair with a higher version, such as `1:old,2:new`, and deploy. New values use version 2; old ones still open with version 1. Keep version 1 listed until every value has been re-encrypted. A re-encryption job is still to be written (see feature status), so for now never remove an old version.
- **If a key is lost,** the numbers it sealed cannot be read. Sellers would need to enter them again. Back the keys up separately from the database.
- **`BLIND_INDEX_KEY`** makes the hashes used to spot the same CNIC on two stores. Changing it breaks those matches until every index is recomputed, so treat it as permanent.
- Production refuses keys that decode to the development placeholders.

### Client addresses and rate limits

Rate limits key on the client address that Express derives from `X-Forwarded-For`, trusting exactly `TRUST_PROXY_HOPS` proxies. Set it to the number of proxies that **append** to that header in front of the API, including the web app's `/api` proxy. A value that is too high lets clients forge their address and escape the limits. A value that is too low puts all users behind one address.

Put a proxy or load balancer in front of the **web** app that sets `X-Forwarded-For`. Server-rendered public pages pass on the last address it appended (and the visitor's browser string), so the API's limits and view counts see each visitor; with nothing in front of the web app, visitors could choose that address.

## First deployment

1. Create the database, and an owner role for it.
2. Create the application role, with a strong password from your secret manager:
   ```sql
   CREATE ROLE zewar_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '...';
   ```
3. Set Valkey or Redis to `maxmemory-policy noeviction`, or queued jobs can be lost. Some managed services default to another policy.
4. Run the migrate image.
5. Start the API and worker, then the web app.
6. Check that `/health/ready` returns 200 on the API and the worker.
7. Terminate TLS at your proxy or load balancer. Pages send an HSTS header.
8. Create the first administrator. There is deliberately no web form or API for this. The person signs up normally, then someone with shell access runs:
   ```sh
   node dist/scripts/grant-platform-role.js admin@example.com ADMIN
   ```
   This is recorded in the audit log and signs the person out. Staff tools stay closed until they turn on two-step verification.

## Continuous integration and delivery

Every push and pull request runs `.github/workflows/ci.yml`: formatting, lint, types, unit tests and builds; integration tests against real PostgreSQL, Valkey, SeaweedFS and Mailpit; malware scanning against real ClamAV; the browser suite on the full Compose stack; a dependency audit; and a secret scan of the whole history.

When CI passes on `main`, `.github/workflows/release.yml` builds the three images and publishes them to the GitHub container registry, each carrying its build provenance and a software bill of materials:

| Image                              | Tags                                                       |
| ---------------------------------- | ---------------------------------------------------------- |
| `ghcr.io/<owner>/zewarhub-api`     | commit SHA, `main`, and `1.2.3` / `1.2` for a `v1.2.3` tag |
| `ghcr.io/<owner>/zewarhub-migrate` | Same                                                       |
| `ghcr.io/<owner>/zewarhub-web`     | Same                                                       |

Deploy by commit SHA, never by `main`, so a release is exactly what CI tested. The rollout to a server is added in M11, once hosting is chosen; until then a release follows [Each release](#each-release) by hand. Dependabot proposes dependency, action and base image updates weekly, and each goes through CI like any change.

## Each release

1. Run the migrate image and wait for it to succeed.
2. Roll out the API and worker, then the web app.

Migrations must stay compatible with the previous release, since old and new code run side by side during a rollout. Split breaking changes across two releases.

The worker needs no extra coordination to run several copies: the relay locks rows, and handlers are idempotent.

## Backup and restore

**PostgreSQL holds the source of truth.** Use point-in-time recovery if your provider offers it, with at least 30 days of retention, plus this logical backup:

```sh
pg_dump --format=custom --no-owner --file="zewarhub-$(date +%F).dump" "$DATABASE_MIGRATION_URL"
```

Store copies encrypted, off the database host, in a different account or region.

To restore into a new, empty database:

```sql
CREATE ROLE zewar_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '...';
```

```sh
pg_restore --no-owner --dbname="$RESTORE_DATABASE_URL" zewarhub-YYYY-MM-DD.dump
```

Then point a staging copy of the app at the database and confirm `/health/ready` returns 200 before switching production traffic.

**Rehearse a restore at least quarterly** with `bash scripts/restore-drill.sh` against a copy of production (see the [operations runbook](operations.md#backups-and-the-restore-drill)). CI runs the same drill on every pull request. An untested backup can't be relied on.

**Valkey** holds queues and rate limits, which can be rebuilt. Unpublished work is safe in `outbox_events`, but jobs already published and not yet finished can be lost if Valkey loses data, so keep persistence on. To replay them, see the [operations runbook](operations.md#background-jobs).

**Object storage** (used from M3) needs versioning on and, for the private bucket, cross-region replication where available.

## Demo data

Outside production, a store can be filled with demo sales so that reports have something to show:

```sh
docker compose exec api node dist/scripts/seed-demo.js <storeId> --days=180
# or, from a checkout: pnpm --filter @zewarhub/api seed:demo <storeId> --days=180
```

The store needs at least one product with a price. Running it again replaces that store's demo data. Demo rows are marked `SEED`, labelled "Demo data" everywhere, never added to real sales, and the command refuses to run when `NODE_ENV` is `production`.

## Design gallery

`DESIGN_GALLERY=true` opens `/design`, which shows sample figures. Compose sets it for local review. Leave it unset on real deployments, where those pages return 404.
