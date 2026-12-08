# Operations runbook

What to do, and in what order, for the routine and the unexpected. Deployment itself, configuration and key rotation are in the [deployment guide](deployment.md).

## Release checklist

1. The pull request's CI is green: formatting, lint, types, unit, integration, ClamAV, browser tests, the **restore drill** and the **load smoke test**, dependency audit and secret scan.
2. Read the new migration(s). Anything that rewrites a large table runs in a quiet hour.
3. Merge. The release workflow publishes `api`, `worker`, `migrate` and `web` images tagged with the commit.
4. Take a database backup (below), then run the `migrate` image once against production.
5. Roll out `api` and `worker`, then `web`. Each waits for `/health/ready` before taking traffic.
6. Check: `/health/ready` on the API and the worker, sign in as a seller and as staff, open a public store page, and watch error logs for ten minutes.
7. Roll back by redeploying the previous images. Migrations only ever add, so the previous code runs on the new schema; if one did not, restore the backup from step 4.

## Deployment from a clean checkout

CI proves this on every pull request: the end-to-end job starts from a fresh checkout, copies `.env.example`, builds every image and runs the stack. By hand:

```sh
git clone https://github.com/Tooba26/zewarhub.git && cd zewarhub
cp .env.example .env            # then set real secrets for anything but local use
pnpm install
pnpm stack:up                   # builds the images, applies migrations, waits for health
pnpm job:ping                   # proves the outbox, queue and worker end to end
```

## Backups and the restore drill

Back up PostgreSQL daily and before every release (deployment guide, "Backup and restore"). Prove that the backups work:

```sh
bash scripts/restore-drill.sh
```

It backs up the running database, restores the backup into a new database, and checks that every table has the same rows, the migration history matches, row-level security, its policies and the integrity triggers came back, and the application role still sees no store data without a store scope. CI runs it after the browser tests on every pull request. **Run it against a copy of production at least quarterly**, and after any change to how backups are taken.

## Load smoke test

```sh
node scripts/load-smoke.mjs --store=<storeId> --product=<productId> --seconds=60 --concurrency=20
```

Twenty visitors browse a public store page, a product page and the product API with pauses like a reader's. It fails if more than 1% of requests error or the 95th-percentile time passes 800 ms. Measured on the 8 GB development machine (Compose, all services): about 45 requests a second with no errors and a worst p95 of 117 ms, with the API at about 420 MB of memory and PostgreSQL at 120 MB. It is a smoke test, not a capacity plan: before a marketing launch, run a longer test against production-sized hardware.

## Background jobs

Jobs are recorded in `outbox_events` in the same transaction as the change they announce, then the relay queues them in Valkey. If Valkey loses data, jobs that were queued but not finished are lost; replay them:

```sh
# What would be replayed since the incident began:
docker compose exec api node dist/scripts/replay-outbox.js --since=2026-11-18T08:00:00Z
# Narrow it to one kind if needed, then apply:
docker compose exec api node dist/scripts/replay-outbox.js --since=2026-11-18T08:00:00Z --type=store.screen --apply
```

Replaying is safe: emails already sent are skipped, and every other job checks the state of what it works on before acting. Each applied replay is written to the audit log.

Scheduled jobs (they re-register on every worker start):

| Job                   | Queue     | Every     | What it does                                                              |
| --------------------- | --------- | --------- | ------------------------------------------------------------------------- |
| `report.cleanup`      | `reports` | hour      | Deletes expired report exports                                            |
| `demand.flush`        | `reports` | 5 minutes | Moves counted views and enquiries into analytics                          |
| `pricing.stale-check` | `trust`   | hour      | Freezes formula prices on out-of-date rates, tells sellers                |
| `trust.refresh-all`   | `trust`   | hour      | Refreshes trust scores of approved stores                                 |
| `outfit.sweep`        | `ai`      | 15 min    | Deletes outfit photos older than 24 hours, unless a saved look keeps them |

Outfit matching is limited for the whole site by `OUTFIT_DAILY_LIMIT` (default 500 outfits a day; `0` turns it off). With `AI_PROVIDER=none` it still works from descriptions, by rules alone.

## Try-on preview

The try-on runs in the customer's browser. Three things on the server side make it work:

- **The face model is served by the web app** from `/mediapipe/` (the model file is committed; its runtime is copied from the `@mediapipe/tasks-vision` package on every build). Nothing is fetched from another company's servers. The runtime does try to send a usage log to `odml.pa.googleapis.com`; the Content-Security-Policy blocks it, which shows as a refused connection in the browser console and is expected. Also, a proxy or CDN in front of the web app must pass `/mediapipe/*` through unchanged.
- **Camera and WebAssembly are allowed on `/en/try-on` and `/ur/try-on` only**, through the `Permissions-Policy` and `Content-Security-Policy` headers the web app sets. A front proxy must not replace those headers.
- **Storage must let the site read images** (a CORS rule allowing `GET` from the site's origin, beside the `POST` rule uploads already need). Without it try-on still shows, but "Save image" is turned off.

Try-on images are checked on the `media` queue (`media.try-on`), like product photos.

## Common tasks

| Task                                   | How                                                                                                                                                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Make someone staff                     | `pnpm --filter @zewarhub/api platform-role <email> REVIEWER` (or `ADMIN`); audited                                                                                                                                      |
| Enter metal rates                      | Staff dashboard, Metal rates (admins only). Do it daily, or prices freeze                                                                                                                                               |
| Change the tola or allowed rate age    | Staff dashboard, Metal rates, Settings (admins only); audited                                                                                                                                                           |
| Switch AI off                          | Set `AI_PROVIDER=none` and restart the API and worker                                                                                                                                                                   |
| Demo data on a non-production store    | `docker compose exec api node dist/scripts/seed-demo.js <storeId>`                                                                                                                                                      |
| Find why an assistant answer looks odd | The answer's `trace` in `assistant_messages` lists tool calls, unmatched numbers, rewrites                                                                                                                              |
| Style profiles for existing products   | `pnpm --filter @zewarhub/api profiles:backfill --apply` queues the published pieces with no profile (`--all` redrafts every one; unchanged pieces are skipped without a model call). Dry run without `--apply`; audited |
| Check style profile accuracy           | `pnpm --filter @zewarhub/api eval:profiles` scores the labelled set with the rules (free). `--provider=anthropic --confirm-cost` uses the real model and costs money: owner approval first                              |

## When something breaks

1. **Check health:** `/health/ready` on the API names the dependency that failed (database, Valkey, storage). The worker serves the same on its own port inside its container.
2. **Database down or full:** the API refuses requests rather than serving partial data. Restore service, then check `outbox_events` for a backlog: the relay catches up by itself.
3. **Valkey down:** sign-in and other rate-limited actions fail closed (refused, not unlimited), and jobs stop. When it is back, replay the outbox from the time it failed.
4. **Storage down:** uploads and media fail; documents and photos are safe in the bucket. Nothing needs replaying unless jobs were lost with Valkey.
5. **A provider fails** (email, AI): the jobs retry with backoff for about a day. AI questions that cannot be answered show "Something went wrong" to the seller; nothing else depends on them.
6. **Suspected data exposure:** stop the affected service, keep the logs, and follow the legal team's breach procedure. The audit log records every cross-store read and every document download, with who and why.
