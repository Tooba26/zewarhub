# ADR 0004: Tenant isolation with three independent layers

Status: accepted, 2026-11-08.

## Decision

Each store's data is protected three times, so a mistake in one layer is caught by the next.

| Layer                            | What it does                                                                                                                                                                                                   | Where                                        |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 1. Route guard                   | Every store route is `/v1/stores/:storeId/...` and declares a permission. The guard checks membership and the role preset. Non-members get **404**, so a store's existence is not revealed                     | `DenyByDefaultGuard`, `@RequirePermission()` |
| 2. Scoped data access            | Store tables are reached only through `TenantDb.run({ userId, storeId })`                                                                                                                                      | `apps/api/src/platform/tenancy/tenant-db.ts` |
| 3. PostgreSQL row-level security | Policies on `stores`, `store_memberships` and `staff_invitations` compare each row with transaction-local `app.user_id` and `app.store_id` settings. The app connects as `zewar_app`, which has no `BYPASSRLS` | Migration `stores_and_access`                |

Platform staff reach across stores only through `TenantDb.platform()`. It sets `app.platform_access`, and writes an audit entry with the reason in the same transaction. Staff routes also require two-step verification.

Accepting an invitation is the one case where a user is not yet a member. A narrow `SECURITY DEFINER` function, `app_invitation_store`, returns the store for a valid token hash and nothing else.

## Evidence

- **Cross-tenant suite:** `apps/api/test/tenant-isolation.int.spec.ts` finds every route whose path contains `:storeId` from the running application. It then calls each one as a member of a different store and expects 404. New routes are covered automatically.
- **Database-level proofs:** the same file connects as the application role. It shows that:
  - with nothing set, no store rows are visible;
  - another store's rows stay hidden even when asked for by ID;
  - writes into another store are refused;
  - settings end with the transaction.
- **Route declarations:** the route-access test fails if any route lacks an access declaration.

## Cost

Measured on the development machine, through Docker's port mapping on Windows:

| Query                                                  | Time per request |
| ------------------------------------------------------ | ---------------- |
| Plain `SELECT 1`                                       | about 1.0 ms     |
| Scoped query, with begin, settings, query and rollback | about 5.8 ms     |

The extra time is network round trips, not database work. The application sets both values in one statement, so production on a local network should add well under a millisecond. M11's load test will confirm this.

## Prisma behaviour found

PostgreSQL also applies the read policy to the row returned by `INSERT ... RETURNING`, which Prisma always uses. A new store is therefore invisible to its own insert until the transaction is scoped to it. The service generates the UUIDv7 first with `SELECT uuidv7()`, scopes the transaction, then inserts.
