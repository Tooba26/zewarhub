# ADR 0001: Dependency choices made while building the foundation

**Status:** Accepted, 2026-11-06. Revisit these at each milestone, or when the listed condition is met.

## Prisma 7.10.1, not npm's `latest`

npm's `latest` tag for Prisma points to `8.0.0-rc`, a pre-release with breaking changes. The version is pinned exactly so nobody can install the RC by accident.

Prisma's preinstall script prints "only supports Node.js 20.19+, 22.12+, 24.0+" on Node 26, although the package's `engines` field accepts `>=24.0`. The migration and integration tests pass on Node 26, so we treat this as a harmless warning. The fallback is Node 24 LTS.

**Revisit:** when Prisma 8 reaches a stable release.

## TypeScript 6.0.3, not 7

`typescript-eslint` requires `<6.1.0` and `@nestjs/swagger` requires `^5.5 || ^6`.

**Revisit:** when both support TypeScript 7.

## ESLint 10 with an unmet peer warning

`eslint-config-next` accepts ESLint 9 and later, but three plugins it depends on (`eslint-plugin-react`, `eslint-plugin-jsx-a11y` and `eslint-plugin-import`) don't yet declare support for ESLint 10.

We kept ESLint 10, confirming with a deliberately broken file that the React and accessibility rules still report errors. `pnpm peers check` shows the warning; it's left visible rather than silenced so it isn't forgotten.

**Revisit:** when those plugins declare support, or sooner if a rule stops working. Accessibility is also covered by axe tests from M1.

## Project-level Node through pnpm

`devEngines.runtime` makes pnpm download Node 26.13.0 for this project, without changing the system Node that other projects on the machine may need. The Docker images use the same version.

## Own Zod integration, no `nestjs-zod`

`nestjs-zod` doesn't support NestJS 12. NestJS 12 validates Zod through `StandardSchemaValidationPipe`, so it isn't needed.

## SeaweedFS for local object storage

MinIO's community edition was archived in April 2026. SeaweedFS is used locally only. The code will depend on the S3 API, not on any storage product (M3).

## Non-default local ports

PostgreSQL, Valkey and other dependencies use host ports such as 55432 and 56379, so ZewarHub can run beside other projects using the standard ports.

## pnpm release-age exclusions

pnpm delays very recently published packages as a supply-chain precaution. It added exact-version exceptions to `pnpm-workspace.yaml` for the versions pinned here, including NestJS 12.4.0 published around this date. They are listed explicitly so they can be reviewed, and can be removed as those releases age.
