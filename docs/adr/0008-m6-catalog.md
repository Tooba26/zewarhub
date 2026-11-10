# ADR 0008: Catalog core (M6)

**Status:** Proposed with M6, 2026-11-10

## Context

The plan (sections 0, 4 and 7) asks for products in three types with their own details, variants, taxonomy, draft saving with version checks, a lifecycle with publish checks, and a stock ledger with low-stock alerts. Publishing must be blocked until the store is approved.

## Decisions

1. **One table per type's details.** `product_jewellery_details`, `product_artificial_details` and `product_artifact_details`, as the plan says. The API accepts only the details for a product's own type, so artificial jewellery can never carry a purity.
2. **Names and descriptions as columns, not a translations table.** The platform has exactly two languages. Columns are typed and validated; a table can be introduced if a third language arrives.
3. **Tags as an array on the product.** Tags are per-product labels, normalised to lower case. A separate tags table adds joins without a current need. Collections are a table, because they have names and are managed on their own.
4. **SKUs in upper case.** They are unique per store with a plain unique key, which also makes them match regardless of case.
5. **Child rows carry `store_id`, tied by composite foreign keys** to their parent's `(id, store_id)`. A variant, detail, stock row or collection link can never point at another store's product, even through a bug, on top of row-level security.
6. **Publishing is enforced twice.** The API checks the store status and the publish checks. A database trigger allows only the listed lifecycle changes and refuses `PUBLISHED` unless the store is approved, reading the store under the caller's own row-level security.
7. **Published products stay complete.** An edit that would fail a publish check on a live product is refused with `PUBLISH_BLOCKED`; the seller unpublishes first.
8. **The stock ledger is the source of truth.** Movements are append-only (no `UPDATE` or `DELETE` for the application). A level starts at zero, and a trigger refuses any level change without a ledger entry in the same transaction that ends at the new level. The level row is locked during a movement, so concurrent movements all count. A variant with history cannot be deleted.
9. **Low-stock alerts fire once per dip.** An alert goes out when stock falls to the level, and re-arms only after stock rises above it. Setting a level is not a dip and sends nothing.
10. **Listing warnings are shared rules.** The same function in `@zewarhub/contracts` drives the editor and the API. They warn and never block, following the plan's rule for screening signals.
11. **Autosave with optimistic locking.** The editor saves shortly after typing stops, sending the version it read. A 409 shows a reload banner instead of overwriting another editor's work.

## Consequences

- Photos and AI disclosure join the publish checks in M7.
- The tola size is fixed for display until the platform setting arrives with metal rates in M10. Stored weights never change.
- Reviewers will need a product view to see listing warnings; they are computed for every product already.
