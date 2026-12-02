# Local development without Docker

On Windows, ZewarHub runs without Docker Desktop. PostgreSQL, Redis, SeaweedFS, Mailpit and ffmpeg run as ordinary Windows programs from the repository's git-ignored `.local/` folder, and the API, worker and web app run as Node processes. Nothing is installed system-wide, and no administrator rights are needed.

The Compose stack (`pnpm stack:up`) still works, and CI uses it on every pull request. The two use the same `.env` and the same ports, so either can run, but not both at once.

## Why

Measured on the development machine (16 GB installed, about 1 GB free in normal use):

| Setup                                            | Memory                                                                 |
| ------------------------------------------------ | ---------------------------------------------------------------------- |
| Docker Desktop with **nothing** running          | about 0.9 GB for its Linux VM alone, before any service                |
| Local services only (`pnpm local:up --services`) | **about 330 MB** (PostgreSQL 165, SeaweedFS 125, Mailpit 20, Redis 15) |
| Whole local stack (`pnpm local:up`)              | **about 880 MB** (services plus API 255, worker 205, web 95)           |

There are also no image builds, which were the largest memory spikes.

## First run

```powershell
pnpm install
pnpm local:up
```

The first `local:up` downloads the pinned programs (about 550 MB, once) into `.local/cache`, checks each one's SHA-256, and unpacks the parts it needs into `.local/bin`. It then creates the database cluster with the same owner and application roles as Compose, creates the storage buckets, builds the apps, applies migrations and starts everything:

```text
Website:  http://localhost:3000/en
API:      http://localhost:4000/health/ready
Mailbox:  http://localhost:58025
```

If `.env` is missing, it is copied from `.env.example`.

## Commands

| Command                    | What it does                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `pnpm local:up`            | Services, migrations, then the built API, worker and web app. Builds are cached when unchanged                   |
| `pnpm local:up --services` | Services only. Then run `pnpm db:deploy`, `pnpm dev` and `pnpm --filter @zewarhub/api dev:worker` for hot reload |
| `pnpm local:up --e2e`      | As `local:up`, with sign-in rate limits off for the browser tests (as `stack:up:e2e` does)                       |
| `pnpm local:up --no-build` | Start what is already built                                                                                      |
| `pnpm local:status`        | What is running and how much memory each part uses                                                               |
| `pnpm local:down`          | Stop everything. Data stays in `.local/data`                                                                     |
| `pnpm local:setup`         | Only download and unpack the programs                                                                            |

Logs are in `.local/logs`. To start again with an empty database and storage, run `pnpm local:down`, then delete `.local/data`.

## Tests

- **Integration tests** (`pnpm test:integration`) use native services on Windows once `pnpm local:setup` has run. Each run starts its own PostgreSQL, Redis, SeaweedFS and Mailpit in a temporary folder on free ports, so it never touches the local stack's data and can run while the stack is up. Set `INTEGRATION_SERVICES=containers` to use Testcontainers instead. CI always uses containers.
- **Browser tests** (`pnpm test:e2e`) run against whichever stack is up. With the local stack, start it with `pnpm local:up --e2e`. The tests run admin commands (granting staff roles, seeding demo sales) directly against the local build instead of through `docker compose exec`. Set `E2E_STACK=compose` or `E2E_STACK=local` to choose the stack explicitly.
- **ClamAV** isn't run locally. Development uses the `eicar-only` scanner, as before. CI runs the real ClamAV tests.
- **The restore drill and the load smoke test** use Compose, and run in CI.

## What runs

| Program    | Version                  | Source                                                | Checksum                                  |
| ---------- | ------------------------ | ----------------------------------------------------- | ----------------------------------------- |
| PostgreSQL | 18.6                     | EDB's official Windows binaries (zip, no installer)   | Recorded on download (EDB publishes none) |
| Redis      | 8.10.3                   | `redis-windows` builds of the official source (MSYS2) | Matches the release's published SHA-256   |
| SeaweedFS  | 4.52 (same as Compose)   | Official release                                      | Matches the published MD5                 |
| Mailpit    | 1.33.0 (same as Compose) | Official release                                      | Matches the release's asset digest        |
| ffmpeg     | 9.0.2                    | gyan.dev release build                                | Matches the release's asset digest        |

Versions and checksums are pinned in `scripts/local/services.mjs`. Changing a version means changing its URL and checksum there.

**Redis instead of Valkey.** Valkey has no Windows build. BullMQ supports Redis 6.2 and later, and the queue, rate-limit and demand-counter tests all pass against this build. Compose, CI and production keep Valkey. Memurai was ruled out: it needs an administrator install, stops every 10 days in its free edition, and isn't on BullMQ's tested list.

**SeaweedFS ports.** Its internal listeners use 18080, 18888, 19333, 28080, 28333, 28888 and 29333, avoiding the defaults (8080, 8888, 9333) that other local tools often use. The app only talks to S3 on 58333, as in Compose.

## Troubleshooting

- **"Port … is already in use":** the Compose stack, or another copy, is running. Run `pnpm stack:down` or `pnpm local:down`.
- **A service won't start:** read its log in `.local/logs`. PostgreSQL's first-run log is `.local/data/postgres-init.log`.
- **Free the memory completely:** quit Docker Desktop from the system tray. Its Linux VM keeps about 1 GB even when no container runs.
