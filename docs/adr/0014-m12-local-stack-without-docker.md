# ADR 0014: Local development without Docker (M12)

**Status:** Proposed with M12, 2026-11-15

## Context

Docker Desktop's Linux VM holds about 0.9 GB on the development machine even with no container running, and building the images causes the largest memory spikes. The owner asked for an alternative to Docker for local work (Phase 2 plan, section 2). CI and production deployment should not change.

## Decisions

1. **Native Windows programs, pinned and verified.** PostgreSQL 18.6 (EDB's binaries zip), Redis 8.10.3 (MSYS2 build of the official source), SeaweedFS 4.52, Mailpit 1.33.0 and ffmpeg 9.0.2 are downloaded into the git-ignored `.local/` folder. Each is checked against a pinned SHA-256 before it is unpacked. That hash is the publisher's where one exists (Redis, Mailpit, ffmpeg; SeaweedFS's MD5 was also checked); EDB publishes none for PostgreSQL, so its hash was recorded from the official download. No installer, service or administrator rights.
2. **Redis stands in for Valkey locally.** Valkey has no Windows build. BullMQ supports Redis 6.2 and later, and every queue, rate-limit and counter test passes against it. Memurai was rejected: it needs an administrator install, stops every 10 days in its free edition, and isn't on BullMQ's tested list. Garnet was rejected because BullMQ is reported not to work with it. Compose, CI and production keep Valkey.
3. **The apps run as Node processes from production builds.** `pnpm local:up` builds the API and web app (one at a time, cached by turbo), applies migrations, and starts the API, worker and the web app's standalone server. The settings match Compose: the same `.env` and ports, and the API trusting one proxy hop (the web server), so per-visitor limits work as in M11.
4. **Integration tests start their own services.** On Windows, once the programs are installed, each run starts a fresh PostgreSQL cluster, Redis, SeaweedFS and Mailpit in a temporary folder on free ports, and deletes them afterwards, just as Testcontainers does. `INTEGRATION_SERVICES` picks either backend explicitly. CI keeps containers.
5. **Browser tests detect the stack.** Admin commands they need (granting roles, seeding demo sales) run against the local build when the local stack is up, and through `docker compose exec` otherwise.
6. **Compose stays first-class.** It's what CI proves on every pull request: clean-checkout deployment, real ClamAV, the restore drill and the load smoke test. Those keep running there.

## Consequences

- Measured: about 330 MB for the services and about 880 MB for the whole stack, against at least 0.9 GB for Docker Desktop before anything runs (and about 3–4 GB with the stack running in it). SeaweedFS runs with a soft Go heap limit (`GOMEMLIMIT=128MiB`); without it, it grew to about 480 MB at rest as storage volumes accumulated.
- ClamAV, the restore drill and the load smoke test aren't run locally; CI covers them.
- The local setup targets Windows. On Linux and macOS, Docker remains the way to run the stack locally.
- The PostgreSQL cluster uses the builtin `C.UTF-8` collation, which sorts by code point. If local and CI ever disagree on text ordering, CI is authoritative.
