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

| Variable                 | Used by      | Notes                                                                        |
| ------------------------ | ------------ | ---------------------------------------------------------------------------- |
| `NODE_ENV`               | API, worker  | Must be `production`. This disables API docs and rejects placeholder secrets |
| `DATABASE_URL`           | API, worker  | `zewar_app` role only                                                        |
| `DATABASE_MIGRATION_URL` | Migrate only | Owner role. **Never give it to the API or worker**                           |
| `VALKEY_URL`             | API, worker  | Use `rediss://` across networks                                              |
| `TRUST_PROXY_HOPS`       | API          | Exact number of proxies in front of the API. Rate limits depend on it        |
| `RELEASE`                | API, worker  | Git commit or version, shown in logs                                         |
| `API_INTERNAL_URL`       | Web          | Private address of the API                                                   |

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

**Rehearse a restore at least quarterly.** An untested backup can't be relied on.

**Valkey** holds queues and rate limits, which can be rebuilt. Unpublished work is safe in `outbox_events`, but jobs already published and not yet finished can be lost if Valkey loses data, so keep persistence on. M11 adds a replay procedure.

**Object storage** (used from M3) needs versioning on and, for the private bucket, cross-region replication where available.

## Design gallery

`DESIGN_GALLERY=true` opens `/design`, which shows sample figures. Compose sets it for local review. Leave it unset on real deployments, where those pages return 404.
