# ADR 0005: Private documents, uploads and malware scanning

Status: accepted, 2026-11-08.

## Flow

1. The owner asks the API to start an upload, stating the file's type and size. Only PDF, JPEG, PNG and WebP up to 10 MB are accepted. The API records the file as waiting and returns a signed form that works for 5 minutes. The form allows one exact key in the **quarantine** bucket, the declared type, and at most the declared size.
2. The browser uploads straight to storage, so large files never pass through the API.
3. The browser reports the upload as finished. The API checks the stored size against the declared size, marks the file as **checking**, and adds a job to the outbox in the same transaction.
4. The worker reads at most the declared size and checks, in this order:
   1. Size, rejecting empty or oversized files.
   2. Malware, so it is always recorded, even when the type is also wrong.
   3. The real type, read from the first bytes, which must match the declared type.
5. A clean file moves to the **private** bucket, with its SHA-256 recorded. A rejected file is deleted, and the reason is recorded in the audit log.
6. Links are only for clean files:
   - Owners can ask for a link. Platform staff can too, through the audited cross-store path, and must give a reason.
   - Each link works for 60 seconds and always downloads as an attachment, never displaying in the browser.
   - Every link is written to `document_access_logs`, which the application can add to but never change.

## Decisions

- **No unmaintained ClamAV wrapper.** `ClamdScanner` speaks clamd's INSTREAM protocol directly, about 80 lines. It keeps the connection open until the verdict, as `clamdscan` does. Half-closing the connection was dropped by Docker Desktop's port proxy, and a test caught it.
- **Fail closed.** No verdict, from a timeout, an error reply or an unreachable daemon, means no pass. The job retries with backoff, and the file stays in quarantine as "checking".
- **Defence in depth on size.** SeaweedFS accepts uploads larger than the signed form allows, although AWS S3 refuses them. The API therefore compares the stored size with the declared size, and the worker never reads beyond the declared size.
- **Storage requires credentials.** Local SeaweedFS now runs with an identity file, so unsigned reads are refused, and signed links and their expiry are tested for real. Before this change, the local "private" bucket was readable by anyone on the machine.
- **Development scanner.** `MALWARE_SCANNER=eicar-only` recognises only the industry-standard EICAR test file, so the whole rejection path works without the 1 GB ClamAV container. Production refuses to start with it.
- **The EICAR string is assembled at run time** in source files, so developer antivirus does not quarantine the repository.

## Evidence

| Test                                                                             | What it proves                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/api/test/documents.int.spec.ts`                                            | Clean upload to download; link expiry; access logging; EICAR rejection and deletion; type mismatch; oversize; refused types; anonymous storage access refused; other stores get 404; managers get 403; scanner outage leaves files pending |
| `apps/api/test/clamd.clamav.spec.ts` (`pnpm --filter @zewarhub/api test:clamav`) | Real ClamAV 1.5.4 detects EICAR, passes a PDF, and handles a 3 MB stream                                                                                                                                                                   |
| `apps/api/src/platform/scanning/scanning.spec.ts`                                | The protocol framing, verdict parsing, and "no verdict means no pass"                                                                                                                                                                      |
| `e2e/tests/documents.spec.ts`                                                    | The same journeys in a browser against the Compose stack                                                                                                                                                                                   |

## Not yet done

- Abandoned uploads, where a form was issued but nothing was uploaded, are not cleaned up yet. A scheduled job will expire them and empty quarantine.
- Encryption at rest depends on the storage provider. SeaweedFS in development does not encrypt. In production, use a provider with server-side encryption turned on.
- Re-scanning stored files when ClamAV signatures update is not built.
