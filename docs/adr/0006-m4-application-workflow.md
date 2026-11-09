# ADR 0006: Store application, status workflow and field encryption (M4)

**Status:** Accepted with M4, 2026-11-09

## Context

M4 adds the store application, the staff review queue and the status workflow from the plan (section 6). The plan requires that risk scoring can never approve, reject or suspend a store, that submissions are immutable, and that CNIC, NTN and similar numbers are encrypted with a key version and matched through a blind index.

## Decisions

1. **The workflow accepts only people.** `StoreWorkflow.change()` takes a `HumanActor` (owner, reviewer or admin, with a user ID). There is no system actor type, so no job can be written that changes a status without inventing a person.
2. **The database enforces it too.** A trigger on `stores` allows only the transitions in the plan, and only when a `store_status_events` row for that change was written in the same transaction. It compares the event's `xmin` with the current transaction ID, because Prisma sets timestamps in the client, so `created_at = now()` would not be reliable. The trigger also applies to the table owner.
3. **Claims are race-safe.** The status update is conditional on the status that was read. Two reviewers claiming together: one gets 200, the other 409, and only one assignment exists.
4. **A draft is one row, saved in parts.** `store_applications` holds the draft, with a `version` for optimistic locking, so two tabs cannot silently overwrite each other. Each submit copies it into `application_submissions` as a JSON snapshot, including the document file IDs and SHA-256 hashes. The application role has no `UPDATE` or `DELETE` on submissions, status events or staff notes.
5. **Documents lock while ZewarHub has the application.** Files attached to the application cannot be removed from submission until it comes back to the seller (more information required). Approved, suspended and rejected stores keep them locked as evidence.
6. **Field encryption.** AES-256-GCM, with a random 12-byte IV per value, and the store ID and field name as additional authenticated data, so a ciphertext copied into another row fails to open. Keys are `version:base64` pairs in `FIELD_ENCRYPTION_KEYS`; the highest version encrypts. Blind indexes are HMAC-SHA256 with a separate key, over the digits only, prefixed by the field kind. Only the last four digits are ever returned; staff can reveal a full number with a reason, which is audited.
7. **Conflict of interest.** Staff who belong to a store cannot act on its case, and see no actions for it.
8. **Owner-only.** The application has its own permissions, `application.read` and `application.manage`, given only to owners, because it holds identity and tax details.

## Consequences

- Every status change is attributable to a named person, in the event table and the audit log.
- Rotating the encryption key is a config change, but removing an old key version needs a re-encryption job that does not exist yet.
- Rotating the blind-index key breaks duplicate matching until indexes are recomputed (relevant from M5).
- Sellers see who acted only as "you" or "ZewarHub", never which member of staff.
