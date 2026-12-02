# ZewarHub

A multi-vendor marketplace where verified stores sell fine jewellery, artificial jewellery and artifacts. Launching in Pakistan, in English and Urdu.

Phase 1 covers the seller side and the admin tools behind it ([plan](docs/PHASE-1-PLAN.md)). Phase 2 adds customers, AI outfit matching and checkout ([plan](docs/PHASE-2-PLAN.md)). See [what works today](docs/feature-status.md).

**Current state: Phase 1 complete (M0 to M11).** Stores apply and are reviewed, sell fine jewellery, artificial jewellery and handmade art from a full catalogue with media, read their analytics and ask an AI assistant, price from metal rates, and appear on public pages that take enquiries. Checkout and payments are Phase 2.

## Requirements

- [pnpm](https://pnpm.io) 12: `npm install --global pnpm@12`
- **Windows:** nothing else. The local stack runs without Docker ([local development](docs/local-development.md)).
- **Linux or macOS:** [Docker](https://www.docker.com/products/docker-desktop/), running, for the Compose stack.

You don't need to change your system Node.js. pnpm downloads the pinned version (Node 26) for this project and uses it for every `pnpm` command.

## Quick start

On Windows, without Docker (about 880 MB of memory for everything):

```sh
pnpm install
pnpm local:up
```

Or the whole stack in containers, on any system:

```sh
cp .env.example .env
pnpm install
pnpm stack:up
```

| Service                  | URL                                  |
| ------------------------ | ------------------------------------ |
| Web app                  | <http://localhost:3000>              |
| API                      | <http://localhost:4000/v1/meta>      |
| API docs                 | <http://localhost:4000/v1/docs>      |
| API health               | <http://localhost:4000/health/ready> |
| Worker health            | `http://localhost:4001/health/ready` |
| Mailpit (captured email) | <http://localhost:58025>             |

Prove that the background job pipeline works. This sends a job through the database, queue and worker, then waits for the result:

```sh
pnpm job:ping
```

Create an account at <http://localhost:3000/en/sign-up>. Confirmation emails, and text messages in development, appear in Mailpit.

Stop everything with `pnpm local:down` (or `pnpm stack:down`). To also delete the local data, delete `.local/data` (or run `docker compose down -v`).

## Developing on your machine

To get hot reload, run only the services, then the apps from source:

```sh
pnpm local:up --services                     # or, with Docker: pnpm infra:up
pnpm db:deploy
pnpm dev                                     # API and web
pnpm --filter @zewarhub/api dev:worker       # worker, in a second terminal
```

Stop the full stack first (`pnpm local:down`, or `docker compose stop web api worker`), as it uses ports 3000 and 4000.

## Commands

| Command                                                    | Purpose                                                                                                           |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `pnpm verify`                                              | Formatting, lint, type checks, unit tests and builds                                                              |
| `pnpm test`                                                | Unit tests                                                                                                        |
| `pnpm local:up` / `local:down` / `local:status`            | The stack without Docker (Windows). `--services` for services only, `--e2e` for browser tests                     |
| `pnpm test:integration`                                    | Integration tests in throwaway services: native on Windows, containers elsewhere and in CI                        |
| `pnpm test:e2e`                                            | Browser tests against the running stack. First run `pnpm --filter @zewarhub/e2e exec playwright install chromium` |
| `pnpm --filter @zewarhub/api test:clamav`                  | Malware scanning against a real ClamAV container. Needs about 1 GB of free memory                                 |
| `pnpm stack:up:e2e`                                        | The stack for browser tests, with sign-in rate limits off. The API integration tests cover the limits             |
| `pnpm --filter @zewarhub/api platform-role <email> <ROLE>` | Give a user a platform role: `REVIEWER`, `ADMIN` or `NONE`                                                        |
| `pnpm db:migrate`                                          | Create and apply a migration in development                                                                       |
| `pnpm db:deploy`                                           | Apply existing migrations                                                                                         |
| `pnpm openapi:export`                                      | Regenerate `docs/api/openapi.json`                                                                                |
| `bash scripts/restore-drill.sh`                            | Back up the running database, restore it into a copy and check the copy                                           |
| `node scripts/load-smoke.mjs --store=<id> --product=<id>`  | A short burst of public traffic with latency and error thresholds                                                 |
| `pnpm --filter @zewarhub/api outbox:replay --since=<time>` | Replay background jobs after Valkey lost data (dry run unless `--apply`)                                          |

## Repository layout

```text
apps/api          NestJS API and background worker (one codebase, two entry points)
apps/web          Next.js frontend
packages/contracts  Zod schemas, error codes and job definitions shared by API and web
packages/config   Shared TypeScript and ESLint configuration
e2e               Playwright browser tests
infra             Dockerfiles and container setup
docs              Plan, architecture, deployment, API docs and decision records
```

## Documentation

- [Architecture](docs/architecture.md)
- [Local development without Docker](docs/local-development.md)
- [Deployment, backup and restore](docs/deployment.md)
- [Operations runbook](docs/operations.md)
- [Security review](docs/security-review.md)
- [API](docs/api.md)
- [Feature status](docs/feature-status.md)
- [Decision records](docs/adr/)

## Design system

See [docs/design-system.md](docs/design-system.md). With the stack running, open <http://localhost:3000/en/design> or <http://localhost:3000/ur/design>.
