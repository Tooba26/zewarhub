# ZewarHub Phase 1: Architecture and Delivery Plan

**Status:** Approved 2026-11-06, with the additions below. Building milestone by milestone.
**Date:** 2026-11-06
**Scope:** Seller side and supporting admin tools for a multi-vendor marketplace for jewellery and handmade art. Customer storefront, cart and checkout are out of scope, but the design leaves room for them.

## 0. Changes made at approval

These override anything later in this document that conflicts with them.

- **P1 approved:** read-only public product pages with an enquiry form. Added to M10.
- **P2 approved:** appeals for rejection and suspension. Added to M5.
- **P3–P7 declined for now.** They can be proposed again later.
- **Tola follows the market.** It is a platform setting, not a constant, defaulting to the 11.664 g figure. Weights stay stored in milligrams, so changing the setting never alters stored data.
- **A website stays optional for stores.** This was the approved plan's default.
- **New store and product types: fine jewellery, artificial jewellery and artifacts.** A store selects one or more; each product has exactly one.

| Rule                              | Fine jewellery                                          | Artificial jewellery                                                             | Artifacts                                                      |
| --------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Key details                       | Metal, purity, weight, gemstones, hallmark, certificate | Base material, plating, stones, size                                             | Material, dimensions, maker, technique                         |
| Purity and hallmark fields        | Used                                                    | **Not available**                                                                | Not available                                                  |
| Gold and silver rate pricing      | Optional                                                | Not available                                                                    | Not available                                                  |
| FBR dealer registration requested | Yes                                                     | No, unless the store also sells fine jewellery                                   | No, unless the store also sells fine jewellery                 |
| Listing checks                    | Standard                                                | Warns on claims such as "real gold" or "24K" unless clearly described as plating | Warns on "antique" or similar claims, which aren't accepted    |

Listing checks are warnings for the seller and signals for reviewers. As with all screening, they never block or penalise automatically.

**Effect on the schema:** `store_types` is added to stores, and `product_type` to products. `product_jewellery_details` keeps fine jewellery details, with new `product_artificial_details` and `product_artifact_details` tables. Application fields and publish checks vary by type (M4 and M6). The public trust score only lists criteria that apply to the store's types.

**"Artifacts" means homemade jewellery and other handmade art** (confirmed 2026-11-07). Antiques and antiquities are out of scope, as trading them can be legally restricted, so the "antique" listing check warns that such items aren't accepted.

Homemade jewellery made with precious metal follows the fine jewellery rules for its metal and purity claims. Otherwise, artifact details cover material, dimensions, maker and technique.

## 1. Inputs and starting point

### Your decisions

| Question      | Decision                           | What it changes                                                                                                        |
| ------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Launch market | **Pakistan**                       | PKR default, CNIC/NTN/SECP/FBR fields, tola and gram weights, Asia/Karachi reporting days, +92 phone numbers, PK IBANs |
| Languages     | **English + Urdu UI**              | Full RTL, Nastaliq typography, mirrored motion, Urdu emails and PDFs, plus a native-speaker review (section 13)        |
| Money flow    | **Platform collects and pays out** | Per-store sub-orders, commission snapshots and a payout ledger exist in the schema now. Phase 1 moves no money         |

The schema stays multi-country: country-specific rules are configuration, not hard-coded branches.

### What the inspection found

- `D:\zewarHub` is empty and is not a Git repository. Milestone 0 runs `git init`, so commits start there.
- **Node 22.13.0 is too old.** The NestJS 12 CLI needs 22.22.3+, 24.15+ or 26+.
- **Docker is installed but its daemon is not running.** Docker Desktop must be started.
- pnpm is not installed, and neither is `gh`. `gh` is optional.

### Findings that affect the design

| Finding (checked 2026-11-06)                                                                                                                                                                             | Consequence                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| npm's `latest` tag for **Prisma points to `8.0.0-rc.30`**, a pre-release with many breaking changes                                                                                                      | Pin **7.10.1**, the latest stable. A plain `pnpm add prisma` would install the RC                                     |
| **TypeScript 7.0.2** is outside the peer ranges of `typescript-eslint` (`<6.1.0`) and `@nestjs/swagger` (`^5.5 \|\| ^6`)                                                                                 | Pin **TypeScript 6.0.3**. Revisit when those packages support 7                                                       |
| `nestjs-zod` does not support Nest 12                                                                                                                                                                    | Not needed: Nest 12 validates Zod natively through Standard Schema and can generate OpenAPI from Zod 4.2+             |
| **MinIO's community edition was archived** in April 2026                                                                                                                                                 | Use **SeaweedFS** (Apache-2.0) locally. Production can use any S3-compatible service                                  |
| `fluent-ffmpeg` and `@react-email/components` are marked unsupported on npm; `clamscan` has had no release since 2024                                                                                    | Run `ffmpeg` directly, use the current `react-email` package, and write a small `clamd` client                        |
| **`.pk` has no entry in IANA's RDAP bootstrap file**                                                                                                                                                     | Domain age is often unavailable for `.pk`. It is reported as "unknown" and never penalised                            |
| **Pakistan has no mandatory hallmarking system**, according to recent reporting                                                                                                                          | A hallmark record must say who verified it. "Verified" cannot be a simple yes/no                                      |
| **Many Pakistani jewellers may sell only through Instagram or Facebook** (my assumption, please confirm)                                                                                                 | Website is optional. Having no website is not a risk factor; social and physical-store proof count instead            |
| **Jewellers are FBR-regulated Dealers in Precious Metals and Stones** (DPMS). Customer due diligence applies to cash transactions of Rs 2 million or more, per press reports of an August 2026 amendment | Collect FBR registration. Get legal advice before checkout (section 13)                                               |
| **Pakistan has no enacted general data protection law**, according to 2026 legal guides                                                                                                                  | Apply GDPR-style controls anyway, and review them if the bill passes                                                  |
| Sarafa associations set local gold rates informally                                                                                                                                                      | Manual rates are the primary source. API providers quote international spot prices, which can differ from local rates |

## 2. Architecture

```mermaid
flowchart LR
  B[Browser] --> W["apps/web<br/>Next.js"]
  W -- "/api/* rewrite and SSR" --> A["apps/api<br/>NestJS REST /v1"]
  B -- "presigned upload" --> S3[("S3-compatible storage<br/>public / private / quarantine")]
  A --> PG[("PostgreSQL 18")]
  A --> V[("Valkey")]
  A -- "outbox relay" --> Q["BullMQ queues"]
  Q --> K["Worker<br/>same codebase, separate process"]
  K --> PG
  K --> S3
  K --> P["Provider ports<br/>AI, SMS, email, scan, rates,<br/>image and AI-media checks"]
```

### Key decisions

1. **NestJS is kept as requested.** Its modules, guards and global pipeline suit "authorization on every endpoint".
2. **API and worker share one codebase with two entry points.** `main.ts` and `worker.ts` build into the same image with different commands, so they scale separately without duplicating code.
3. **One Next.js app** with route groups for public, seller and admin pages. The future storefront joins as another route group or a separate app using the same API.
4. **Same-origin API through a Next.js rewrite.** The browser only talks to the web origin, so sessions can use first-party cookies with no CORS. The API remains independently deployable and can serve other clients directly later.
5. **Direct-to-storage uploads with presigned URLs.** Large files bypass the app servers. Nothing is usable until the worker has validated it.
6. **Ports and adapters for every external provider.** Each has a mock adapter that visibly labels its results as mock data.
7. **Transactional outbox.** Jobs are written in the same transaction as the business change, so a crash cannot lose one.
8. **PostgreSQL is the only source of truth for figures.** Rollups are rebuildable caches and are tested against the base tables.

### Verified stack

Versions were checked on npm on 2026-11-06 and are pinned exactly, with lockfile and update PRs.

| Area          | Choice                                                      | Notes                                                                                                              |
| ------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Runtime       | Node **26 LTS**                                             | Fall back to 24 LTS if a native dependency fails in M0                                                             |
| Language      | TypeScript **6.0.3**                                        | See section 1                                                                                                      |
| Monorepo      | pnpm **12.18**, Turborepo **2.11**                          | Install pnpm with `npm i -g`                                                                                       |
| Frontend      | Next.js **16.4.5**, React **19**, Tailwind **4.3**          | Turbopack, `proxy.ts`                                                                                              |
| i18n          | next-intl **4.14**                                          | `/en` and `/ur` routes                                                                                             |
| Motion        | Motion **14**, Lenis **1.3**                                | Lenis on public pages only. GSAP is not installed unless a specific effect justifies it                            |
| Data UI       | TanStack Query **5**, Recharts **3**, React Hook Form       |                                                                                                                    |
| Drag and drop | `@dnd-kit/react` **0.5**                                    | Pre-1.0 but maintained. `@dnd-kit/core` has had no release since 2024. Keyboard reorder buttons are always present |
| Backend       | NestJS **12.4** (ESM, Express), `@nestjs/swagger` **12.1**  | ESM is required by Better Auth                                                                                     |
| Validation    | Zod **4.6** in `packages/contracts`                         | Shared by API, web and OpenAPI generation                                                                          |
| Database      | PostgreSQL **18**, Prisma **7.10.1**, `@prisma/adapter-pg`  | Supported to 2030. SQL migrations; raw SQL for RLS and analytics                                                   |
| Auth          | Better Auth **1.7** with 2FA, argon2id hashing              | See section 5. M2 spike decides                                                                                    |
| Queue         | BullMQ **6.7**, Valkey                                      | `maxmemory-policy=noeviction` required. Works with Redis too                                                       |
| Storage       | AWS SDK v3 S3 client                                        | SeaweedFS locally                                                                                                  |
| Media         | sharp **0.35**, `ffmpeg` binary                             | Argument arrays only, never a shell string                                                                         |
| Security      | helmet **8**, `@nestjs/throttler` **6.7**                   | Limits stored in Valkey                                                                                            |
| Logging       | nestjs-pino **5.3**                                         | JSON logs, request IDs, redaction                                                                                  |
| PDF           | Headless Chromium through Playwright in the worker          | Needed for correct Nastaliq shaping. Local HTML templates, network disabled                                        |
| Testing       | Vitest **5**, Testcontainers, Playwright **1.65**, axe-core |                                                                                                                    |
| Lint          | ESLint **10**, typescript-eslint **8**, Prettier            |                                                                                                                    |

Each dependency gets a version and docs check when installed, as you asked.

## 3. Repository structure

```text
zewarHub/
├─ apps/
│  ├─ api/
│  │  ├─ prisma/            schema, migrations, seed/
│  │  └─ src/
│  │     ├─ main.ts         HTTP entry
│  │     ├─ worker.ts       queue worker entry
│  │     ├─ platform/       config, db, logging, errors, outbox, storage,
│  │     │                  crypto, rate limiting, audit, health
│  │     ├─ ports/          ai, sms, email, malware-scan, image-match,
│  │     │                  ai-media, metal-rates, captcha (+ mock adapters)
│  │     └─ modules/
│  │        ├─ identity/    auth, sessions, 2FA, phone verification
│  │        ├─ access/      roles, permissions, memberships, guards
│  │        ├─ stores/      store profile, public page, staff
│  │        ├─ applications/ workflow, submissions, documents
│  │        ├─ screening/   website, duplicate, image checks, risk score
│  │        ├─ moderation/  review queue, notes, reports, suspensions
│  │        ├─ catalog/     products, variants, taxonomy, CSV, certificates
│  │        ├─ media/       upload, processing, AI disclosure and disputes
│  │        ├─ pricing/     metal rates, formula pricing
│  │        ├─ inventory/   stock ledger, low-stock alerts
│  │        ├─ commerce/    order model only (no checkout)
│  │        ├─ analytics/   metrics, reports, exports
│  │        ├─ assistant/   AI chat, summaries, content generation
│  │        ├─ trust/       public badge and trust score
│  │        └─ notifications/
│  └─ web/
│     ├─ app/[locale]/      (public) (auth) (seller) (admin)
│     ├─ components/        ui/, motion/, charts/, feature components
│     ├─ messages/          en.json, ur.json
│     └─ proxy.ts           locale routing, coarse redirects (not a security boundary)
├─ packages/
│  ├─ contracts/            Zod schemas, types, error codes, permissions
│  └─ config/               shared tsconfig, ESLint, Prettier
├─ e2e/                     Playwright suites
├─ infra/                   Dockerfiles, Compose, backup and restore scripts
├─ docs/                    this plan, architecture, deployment, API, ADRs
└─ .github/workflows/       CI
```

Modules talk through exported services, never each other's tables. An automated dependency rule enforces this, including the rule in section 6.

## 4. Database schema

Conventions:

- UUIDv7 primary keys and `timestamptz` columns.
- **Money is an integer in minor units plus an ISO currency code**, never a float.
- **Weight is an integer in milligrams.** Tola is a display conversion only.
- **Purity is millesimal fineness** (21K = 875, 22K = 916).
- Soft delete only where required by the workflow.

| Domain                   | Tables                                                                                                                                                                               | Important details                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **Identity**             | `users`, `sessions`, `accounts`, `verifications`, `two_factors`, `phone_verifications`                                                                                               | Hashed credentials and OTPs. `platform_role` is `NONE`, `REVIEWER` or `ADMIN`. Customers are ordinary users with no membership                 |
| **Access**               | `store_memberships`, `membership_permissions`, `staff_invitations`                                                                                                                   | A user may belong to several stores. Roles are presets over a permission list                                                                  |
| **Stores**               | `stores`, `store_contacts`, `store_addresses`, `store_links`, `store_policies`                                                                                                       | `status` enum, `country_code`, `currency`, `timezone`. Every new store defaults to Pakistan settings                                           |
| **Applications**         | `application_submissions`, `application_documents`, `store_status_events`, `information_requests`                                                                                    | A submission is an immutable snapshot. `store_status_events.actor_user_id` is `NOT NULL`                                                       |
| **Sensitive data**       | `store_sensitive_fields`                                                                                                                                                             | CNIC, NTN, IBAN and similar: AES-256-GCM with key version, plus HMAC blind index for matching. Only last 4 characters are shown by default     |
| **Screening**            | `screening_runs`, `website_checks`, `domain_verifications`, `duplicate_matches`, `image_fingerprints`, `image_matches`, `risk_assessments`, `risk_reasons`                           | Assessments are versioned and append-only; each reason stores rule ID, points and evidence                                                     |
| **Moderation**           | `review_assignments`, `review_notes`, `document_reviews`, `store_reports`, `suspensions`                                                                                             | Report intake is separate from enforcement                                                                                                     |
| **Audit**                | `audit_logs`, `document_access_logs`                                                                                                                                                 | Written in the same transaction as the action. App DB role has no `UPDATE` or `DELETE` on these tables                                         |
| **Catalog**              | `products`, `product_variants`, `product_jewellery_details`, `product_gemstones`, `product_translations`, `categories`, `collections`, `collection_products`, `tags`, `product_tags` | SKU unique per store. `version` column for optimistic locking. Categories are global; collections belong to a store                            |
| **Verification records** | `certificates`, `hallmarks`                                                                                                                                                          | `issuer`, `number`, document, and `verification_level`: `SELLER_DECLARED`, `DOCUMENT_REVIEWED` or `ISSUER_CONFIRMED`                           |
| **Media**                | `media_assets`, `media_renditions`, `product_media`, `media_ai_signals`, `ai_disclosure_disputes`                                                                                    | `ai_disclosure` is required: `NOT_AI`, `AI_EDITED` or `AI_GENERATED`, with no default. Scan and processing status included                     |
| **Inventory**            | `inventory_levels`, `inventory_movements`                                                                                                                                            | Append-only ledger. `reserved` column ready for checkout                                                                                       |
| **Pricing**              | `metal_rates`, `pricing_rules`, `price_calculations`                                                                                                                                 | Rate source, effective time and who entered it. Every calculation is stored                                                                    |
| **Commerce**             | `customers`, `orders`, `store_orders`, `store_order_items`, `payments`, `refunds`, `store_ledger_entries`, `payouts`                                                                 | One order has many per-store sub-orders. Items snapshot price and title; sub-orders snapshot commission. `data_source` is `SEED` or `CHECKOUT` |
| **Analytics**            | `demand_events`, `store_daily_metrics`, `report_exports`                                                                                                                             | Events for views, wishlists and enquiries, also tagged with `data_source`                                                                      |
| **AI**                   | `ai_generations`, `assistant_threads`, `assistant_messages`, `ai_usage`                                                                                                              | Stores tool calls, provider, model and cost; content suggestions need seller acceptance                                                        |
| **Trust**                | `trust_snapshots`                                                                                                                                                                    | Score, criteria met and rule version                                                                                                           |
| **Platform**             | `outbox_events`, `notifications`, `notification_preferences`, `csv_imports`, `csv_import_rows`, `idempotency_keys`                                                                   |                                                                                                                                                |

Indexes are created with the features that need them, starting with `(store_id, created_at)` on analytics tables and unique per-store SKU.

### Tenant isolation: three independent layers

1. **Route guard:** every store route is `/v1/stores/:storeId/...`. The guard checks membership and permission.
2. **Scoped data access:** repositories take a `TenantContext`, not a loose `storeId` argument.
3. **PostgreSQL row-level security:** on store-owned tables, the app connects as a non-owner role with no `BYPASSRLS`. A transaction-scoped `set_config` carries the store, and admin access uses a separate, audited path.

Layer 3 depends on how Prisma 7 behaves with this pattern. M2 tests it, including connection cost. If it is unworkable I will report this rather than quietly dropping it.

## 5. Authentication, authorization and security

**Authentication.** I recommend Better Auth over custom code. It provides sessions, email verification, reset, TOTP and backup codes, and has account lockout on 2FA, while the tables remain ours.

There is no official NestJS guide in the docs I read, so M2 starts with a spike. It must confirm mounting at `/v1/auth`, audit hooks, OpenAPI output, Valkey-backed rate limits and encrypted TOTP secrets. If any fail, the fallback is a small first-party implementation using argon2id and opaque database sessions, and I will tell you before taking it.

**Roles**

| Role          | Scope    | Can do                                                           |
| ------------- | -------- | ---------------------------------------------------------------- |
| Owner         | Store    | Everything for the store, including staff and bank details       |
| Manager       | Store    | Catalog, inventory, analytics, not bank details or ownership     |
| Catalog staff | Store    | Products, media, inventory                                       |
| Analyst       | Store    | Read analytics and exports                                       |
| Reviewer      | Platform | Review queue, documents, notes, information requests             |
| Admin         | Platform | Reviewer plus approve, reject, suspend, config. 2FA is mandatory |
| Customer      | Future   | Reserved; has no seller access                                   |

**Deny by default.** A global guard rejects any route without `@Public()` or `@RequirePermission()`. A test lists every route from Nest's router and **fails CI** if one is undeclared. A second suite tries every store route with another store's credentials.

| OWASP Top 10:2025 category                 | Control                                                                                                                                      |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| A01 Broken Access Control                  | Sections 4 and 5, with tests above. Foreign store IDs return 404                                                                             |
| A02 Security Misconfiguration              | Helmet and strict CSP, API docs closed in production, config validated at start-up                                                           |
| A03 Software Supply Chain Failures         | Pinned versions, lockfile-only CI installs, update PRs, `pnpm audit` and image scan in CI                                                    |
| A04 Cryptographic Failures                 | Field encryption, blind indexes, TLS, key rotation through key versions                                                                      |
| A05 Injection                              | Zod at every boundary, parameterised queries, CSV formula escaping on export                                                                 |
| A06 Insecure Design                        | Risk cannot change status (section 6). The AI has no write tools (section 8)                                                                 |
| A07 Authentication Failures                | Argon2id, lockout, breached-password check, session rotation, step-up for sensitive actions                                                  |
| A08 Software or Data Integrity Failures    | Append-only audit, immutable submissions, signed upload conditions, seed blocked in production                                               |
| A09 Security Logging and Alerting Failures | Structured logs with redaction, audit trail for sensitive actions, alerts on repeated denials and failed logins                              |
| A10 Mishandling of Exceptional Conditions  | Fail closed: unavailable scanner leaves files pending, stale rates freeze prices, unknown errors return safe problem responses               |
| Server-side request forgery (also guarded) | Website checks reject private and metadata IPs, re-check DNS on each redirect, limit redirects, size and time. CSV import has no remote URLs |

**Other protections**

- **CSRF:** `SameSite=Lax`, session cookies with `Secure`/`HttpOnly`, and an `Origin` check on all state-changing requests.
- **Rate limits:** per IP and per account on auth, OTP, reports and AI, and per store on uploads and exports.
- **Secrets:** environment variables only, with `.env.example` and secret scanning in CI.

**Private documents**

1. The browser uploads through a short-lived presigned POST to the **quarantine** prefix, with size limits enforced.
2. The worker checks real file type from magic bytes, not the file name or browser's stated type.
3. It scans through ClamAV. If the scanner is unavailable, the file **stays pending** rather than passing.
4. Clean files move to a **private bucket with no public access**, encrypted at rest.
5. Reviewers get a URL valid for 60 seconds, forced to download, and logged with the viewer and reason.

Public product images are re-encoded, which removes hidden payloads and GPS metadata. AI-media signals are extracted first.

## 6. Application workflow and scam prevention

| From                      | To                        | Who      | Requirement                                                   |
| ------------------------- | ------------------------- | -------- | ------------------------------------------------------------- |
| Draft                     | Submitted                 | Owner    | Email and phone verified, required fields and clean documents |
| Submitted                 | Under Review              | Reviewer | Claims the case                                               |
| Under Review              | More Information Required | Reviewer | Specific request listed                                       |
| More Information Required | Submitted                 | Owner    | New immutable submission                                      |
| Under Review              | Approved / Rejected       | Admin    | Reason required                                               |
| Approved                  | Suspended                 | Admin    | Reason required; linked to report if any                      |
| Suspended                 | Under Review              | Admin    | Reinstatement review                                          |
| Suspended                 | Rejected                  | Admin    | Permanent closure, reason required                            |
| Rejected                  | Under Review              | Admin    | Reopen only, reason required                                  |

Every other transition is refused with `409`. Sellers can list products only while **Approved**. A suspended store's listings disappear immediately without changing product data, and its owner keeps read access to their own data.

### Risk scoring cannot make a decision

This is enforced structurally, not just by convention:

- The status service accepts only a `HumanActor`, and `actor_user_id` is `NOT NULL`.
- A dependency rule stops the `screening` module from importing the workflow service. CI fails if this is broken.
- A test runs screening at maximum risk and asserts that no status changed.

### Initial risk rules

Scores run 0–100, and bands only order the queue. Each reason shows its evidence. Points are starting values to tune with reviewers.

| Signal                                          | Points | Note                                |
| ----------------------------------------------- | ------ | ----------------------------------- |
| Identity document already used by another store | +40    | Exact file or CNIC match            |
| Bank account (IBAN) shared with another store   | +35    | Blind-index match                   |
| Linked to a suspended or rejected store         | +30    | Any strong identifier               |
| Phone shared with another store                 | +20    | Family businesses can be legitimate |
| Product images match another store              | +20    | Wholesalers may share images        |
| Submitted domain not proven as controlled       | +15    | Only if a website was submitted     |
| Website registered under 90 days ago            | +15    | Only if age is known                |
| Website has no valid HTTPS                      | +5     |                                     |
| Sample images found elsewhere online            | +10    | Only with a provider key            |
| No website                                      | **0**  | Not a risk factor                   |
| Domain age unavailable, e.g. `.pk`              | **0**  | Reported as "unknown"               |

**Website check.** Domain control is proven by a DNS TXT record or a `/.well-known/` file. RDAP supplies domain age where available; for `.pk` the reviewer gets a link for manual lookup.

**Duplicates.** Stores are compared on normalised name, documents (SHA-256), CNIC, NTN, phone, email, domain, social handle and IBAN. Matches never show one store's raw details to another; reviewers see them only through audited access.

**Images.** A perceptual hash is compared across stores, with no external service required. It catches copies and light edits, not all manipulations.

**Reports.** The public page has a rate-limited report form with CAPTCHA. Reports enter the admin queue; they never affect the store automatically.

**Public wording.** A suspended store's page reads "currently unavailable", with no accusation.

### External services

| Purpose             | Key needed?                              | Development default                      | Production options                                          |
| ------------------- | ---------------------------------------- | ---------------------------------------- | ----------------------------------------------------------- |
| Email               | Yes, or SMTP login                       | Mailpit in Docker                        | SMTP, SES, Resend                                           |
| SMS OTP             | **Yes**                                  | Mock, code in server logs                | Twilio or a Pakistani SMS aggregator                        |
| Domain age          | No                                       | RDAP with recorded fixtures in tests     | RDAP                                                        |
| Malware scan        | No, self-hosted                          | Compose ClamAV profile, or labelled mock | ClamAV                                                      |
| Web image search    | **Yes**                                  | Mock                                     | Google Vision, TinEye                                       |
| AI-media detection  | **Yes** for ML; metadata checks are free | Metadata plus mock                       | Hive, Sightengine                                           |
| AI text             | **Yes**                                  | Deterministic mock                       | Claude, or any provider through the port                    |
| Metal rates         | Optional                                 | Manual entry                             | Commercial API, with manual fallback                        |
| CAPTCHA             | **Yes**                                  | Mock                                     | Cloudflare Turnstile or similar                             |
| CNIC or NADRA check | Restricted access                        | Not built                                | Reviewer inspects documents by hand; a port allows it later |

## 7. Products and pricing

- **Lifecycle:** Draft, Published, Unpublished, Archived. Drafts auto-save with version checks, so two editors cannot silently overwrite each other.
- **Publish checks:** store Approved, at least one processed image, **AI disclosure set on all media**, valid price, and required jewellery details.
- **Details:** metal, purity, gross and net weight (grams and tola), gemstones with type and carat, size, hallmark and certificate.
- **Media:** images and video, drag-and-drop order with a keyboard alternative, compression, thumbnails and video posters.
- **CSV import:** validate first, show a per-row report, then commit. Idempotent by SKU, with a downloadable error file. Media is attached afterwards.
- **Inventory:** every change is a ledger entry. Low-stock alerts fire once per threshold crossing.

**AI-media checks are only signals.** The worker reads C2PA credentials and metadata, and calls an ML detector if configured. A suspected mismatch warns the seller and can open an admin dispute. **Nothing is blocked or penalised automatically**, and the UI says detection is not proof.

**Rate-based pricing (optional per variant):**

```text
price = (net weight × fineness/1000 × metal rate) + making charge + gemstone value + markup
```

- Admins enter rates per gram or per tola, with an optional API provider.
- Rates older than a set limit **freeze formula prices and alert the seller**, rather than repricing from stale data.
- Each result is stored in `price_calculations`, so any price can be explained.

## 8. Analytics and AI

**Figures.** All metrics are defined once in `analytics`, with a test against hand-calculated seed data.

| Metric              | Definition                                                             |
| ------------------- | ---------------------------------------------------------------------- |
| Revenue             | Sum of paid sub-order item totals, minus refunds, excluding commission |
| Orders              | Sub-orders with paid or later status                                   |
| Average order value | Revenue divided by orders                                              |
| New customer        | First paid sub-order at **this store** falls within the period         |
| Returning customer  | Has an earlier paid sub-order at this store                            |
| Most demanded       | Views, wishlists and enquiries, with weights shown                     |
| Best sellers        | By quantity and by revenue, separately                                 |

Report days use the store's timezone, `Asia/Karachi` by default.

**Exports** run as background jobs to CSV (with formula escaping) and PDF (in English or Urdu), stored privately and expiring after a set time.

**The AI assistant cannot invent numbers:**

1. It has no SQL access and calls a fixed set of read-only tools, such as `getRevenue(range)`.
2. **The store ID comes from the session and is not a tool parameter**, so a prompt cannot reach another store.
3. Figures in a reply are checked against tool results. An unmatched number causes one retry, then a plain table of the real data.
4. Charts and figures are shown as structured data, not generated text.
5. Forecasts come from a simple deterministic model in code, and are labelled "Forecast" with the method named.
6. Product text and other seller data are treated as untrusted input to reduce prompt injection, and the assistant has no write tools.
7. Each store has usage limits, and costs are recorded.

**Content suggestions** cover titles, descriptions, tags and English/Urdu translations. They are drafts the seller must accept, with no automatic publishing.

### Seed data and the empty-data problem

Without checkout, **real sellers will have no real orders in Phase 1**, so revenue reports will be empty for them outside demo data.

- Seed rows have `data_source = SEED`, and a dashboard banner says "Demo data".
- Real and seed data are never combined. The seed command refuses to run in production.
- In production, the dashboard shows useful empty states instead.

Views, wishlists and enquiries have the same gap; proposal P1 in section 11 would address part of it.

## 9. API design

- **Base:** `/v1`, with OpenAPI from shared Zod schemas. Swagger UI at `/v1/docs` outside production.
- **Errors:** RFC 9457 `application/problem+json`, with stable codes and request ID.
- **Lists:** cursor pagination.
- **Writes:** `version` for optimistic locking; `Idempotency-Key` on bulk and export calls.
- **Long tasks:** return `202` with a job resource.

| Area        | Main routes                                                                                                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Auth        | `/v1/auth/*`, `/v1/me`, `/v1/me/phone/verify`                                                                                                                            |
| Stores      | `POST /stores`, `GET/PATCH /stores/:id`, `/stores/:id/staff`, `/stores/:id/policies`                                                                                     |
| Application | `GET/PATCH /stores/:id/application`, `POST .../submit`, `/documents`, `/domain-verification`                                                                             |
| Uploads     | `POST /stores/:id/uploads`, `POST /stores/:id/uploads/:uploadId/complete`                                                                                                |
| Catalog     | `/stores/:id/products` plus `duplicate`, `publish`, `unpublish`, `archive`; `/variants`, `/media`, `/imports`, `/collections`                                            |
| Inventory   | `/stores/:id/inventory`, `/stores/:id/inventory/movements`                                                                                                               |
| Analytics   | `/stores/:id/analytics/{summary,timeseries,customers,products,demand}`, `/stores/:id/exports`                                                                            |
| AI          | `/stores/:id/assistant/threads`, `/stores/:id/ai/{summaries,product-content}`                                                                                            |
| Admin       | `/admin/review-queue`, `/admin/stores/:id/{transitions,notes,documents,risk,duplicates}`, `/admin/reports`, `/admin/disputes`, `/admin/metal-rates`, `/admin/audit-logs` |
| Public      | `/public/stores/:slug`, `/public/stores/:slug/reports`                                                                                                                   |
| Ops         | `/health/live`, `/health/ready`                                                                                                                                          |

## 10. Frontend experience

**Proposed direction, shown for sign-off in M1:** a quiet, gallery-like feel inspired by a jeweller's display case.

- **Colour:** warm ivory and deep aubergine-ink, with antique gold used sparingly. Gold on ivory fails contrast for text, so it is used for accents only. All text meets WCAG AA.
- **Type:** an elegant display serif and a clean sans for English. Noto Nastaliq Urdu for Urdu, with a clearer Naskh option being tested for dense tables.
- **Layout:** generous whitespace and fine rules on public pages; dense but calm dashboards.

**Urdu and RTL are built in from the first component:**

- CSS logical properties only, enforced by lint.
- Nastaliq gets its own type scale and line height, because its tall forms clip in Latin-sized rows.
- Direction-aware motion, so slides mirror in Urdu.
- Numbers, SKUs and IBANs use Western digits, wrapped in bidi isolation. Charts mirror layout but keep numeric readability.
- E2E and visual checks run in **both** languages.

**Motion**

- Route transitions, staggered scroll reveals, media hover effects and micro-interactions.
- Only `transform` and `opacity` are animated. Lenis runs on public pages only; dashboards keep native scrolling.
- `prefers-reduced-motion` removes movement and smooth scrolling, with a Playwright test.
- Lighthouse budgets in CI: LCP and INP on key pages.

Every data page has loading, empty and error states, is keyboard accessible, passes axe checks, and works from 360 px wide.

## 11. Proposed extras (not included unless you approve)

| #      | Proposal                                                      | Why                                                                                                                            | Size |
| ------ | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---- |
| **P1** | **Read-only public product pages with an enquiry form**       | Gives sellers **real** views and enquiries in Phase 1. Published products otherwise have almost nowhere to appear. Recommended | M    |
| P2     | Appeals for rejection or suspension                           | Fairness and fewer support disputes. Recommended                                                                               | S    |
| P3     | Two-person approval for high-risk approvals and reinstatement | Reduces insider fraud and reviewer error                                                                                       | S    |
| P4     | Passkeys for admins                                           | Stronger phishing resistance                                                                                                   | S    |
| P5     | Data export and account deletion requests                     | Good practice ahead of a future privacy law                                                                                    | S    |
| P6     | Error tracking and OpenTelemetry tracing                      | Easier production debugging                                                                                                    | S    |
| P7     | Masha and ratti display beside tola                           | Common in traditional jewellery trade (confirm with sellers)                                                                   | S    |

## 12. Milestones

Each milestone ends with lint, type checks, tests and builds passing, the app still runnable, commits, and a report of what was built, how to test it and what decisions I need.

**Definition of done:** a feature works from UI to database in a real browser or integration test. Anything exercised only through a mock adapter is reported as **"verified with mock"**, not as complete with the real provider.

| #       | Milestone              | Delivers                                                                                                          | Exit proof                                                            |
| ------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| **M0**  | Foundation             | Monorepo, Compose stack, Dockerfiles, env validation, logging, errors, OpenAPI, health checks, outbox, worker, CI | `docker compose up`, health green, sample job runs, CI passes         |
| **M1**  | Design system          | Tokens, components, motion, EN/UR shell, RTL, accessible states, gallery page                                     | **You approve the look**; axe and reduced-motion tests pass           |
| **M2**  | Identity and access    | Auth spike, registration to reset, 2FA, phone OTP port, RBAC, RLS, audit, rate limits, staff invitations          | E2E for auth; route-declaration and cross-tenant suites               |
| **M3**  | Storage and documents  | Presigned uploads, validation, ClamAV, private storage, audited access                                            | EICAR test file rejected, foreign user refused, URL expiry tested     |
| **M4**  | Application and review | Multi-step application, status workflow, admin queue, notes, requests, decisions, notifications                   | E2E through every status in EN and UR                                 |
| **M5**  | Screening and safety   | Website checks, duplicates, fingerprints, risk reasons, reports, suspension                                       | Seeded scam scenarios show reasons; "cannot auto-decide" tests        |
| **M6**  | Catalog core           | Products, variants, details, taxonomy, draft saving, lifecycle, stock ledger, low-stock alerts                    | E2E create to publish; publish blocked when not Approved              |
| **M7**  | Media and bulk         | Image and video pipeline, ordering, AI disclosure, signals, disputes, CSV import                                  | Real file processing tested; disclosure required; CSV errors reported |
| **M8**  | Commerce and analytics | Order model, seed generator, metrics, charts, date filters, CSV and PDF exports                                   | Figures match hand-calculated fixtures; Urdu PDF inspected            |
| **M9**  | AI features            | Provider port, assistant, summaries, content suggestions, forecast                                                | Fabricated-number and injection tests; isolation proven               |
| **M10** | Trust and pricing      | Public store page, badge, trust score, certificates, metal rates, formula pricing                                 | Public page E2E; stale-rate freeze tested                             |
| **M11** | Hardening and release  | Security review, load smoke test, docs, backup and **tested restore**                                             | Full E2E, restore drill, deployment from clean checkout               |

M2, M4 and M8 are the largest. M5 includes appeals (P2), and M10 includes public product pages with enquiries (P1).

### Public trust score

It starts at 0 and lists only criteria that were actually checked:

- Application approved by reviewers.
- Identity and business documents reviewed.
- Email and phone verified.
- Website or store ownership confirmed.
- Policies published.
- AI-media disclosures complete, with no upheld dispute.
- Time on platform.

It shows the met and unmet criteria beside the score, and it states that verification is not a guarantee. It stays separate from internal risk data, which is never made public, as that would teach fraudsters what to avoid. Customer-review signals can be added after checkout.

### Tests

| Layer         | Tools                  | Focus                                                       |
| ------------- | ---------------------- | ----------------------------------------------------------- |
| Unit          | Vitest                 | State machine, risk rules, pricing, metrics, number checker |
| Integration   | Vitest, Testcontainers | Real Postgres, Valkey and storage; RLS; queues              |
| E2E           | Playwright             | Critical flows in EN and UR, responsive widths              |
| Accessibility | axe-core               | Key pages in both directions                                |

CI runs lint, type checks, tests, builds, Docker builds, secret scanning and dependency audit.

### Documentation delivered

`README.md`, `docs/architecture.md`, `docs/deployment.md` (including backup, restore and key rotation), `docs/api.md` plus generated OpenAPI, `docs/adr/`, and `docs/feature-status.md`, which states what is real, mocked or pending for each feature.

## 13. Risks and items for specialists

| Item                                     | Why it matters                                                                                                                               | Action                                                       |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| **Legal: DPMS and AML**                  | ZewarHub and its stores may have FBR duties, particularly once payments begin. My research relied partly on press reports of the 2026 change | Get Pakistani counsel to advise before launch                |
| **Legal: collecting payments**           | Taking and paying out customer funds likely requires a licensed payment partner                                                              | Resolve before the checkout phase; no impact on Phase 1 code |
| **Legal: identity data**                 | CNIC copies are highly sensitive, and retention periods are a legal decision                                                                 | Retention is configurable; counsel sets the values           |
| **Urdu copy**                            | I can draft UI strings, but a native reviewer should check them. AI translation can be wrong about jewellery terms                           | Budget a review before launch                                |
| **Provider access**                      | Pakistani SMS routes and rate APIs need commercial accounts                                                                                  | Mocks allow building; you supply keys later                  |
| **Detection accuracy**                   | Image matching and AI detection produce false positives                                                                                      | Signals only; humans decide                                  |
| **Phase 1 scale**                        | Perceptual-hash comparison is a table scan, fine for early volume                                                                            | Documented threshold and an index upgrade path               |
| **Pre-1.0 and fast-moving dependencies** | `@dnd-kit/react` is pre-1.0, Prisma 8 is coming                                                                                              | Wrapped behind local components; upgrades are deliberate     |
| **Machine resources**                    | ClamAV can need 2–3 GB of RAM                                                                                                                | Optional Compose profile; CI uses it for scan tests          |

The tola will be a configurable value, defaulting to 11.664 g. I could not confirm this from a Pakistani trade source in my research, and 11.6638 g also circulates. The gap is tiny per tola, but sellers and invoices should use one agreed figure, so please confirm it.

## 14. What I need from you

**Decisions**

1. Approve this plan, or tell me what to change.
2. Approve or decline proposals **P1–P7**. I recommend P1 and P2.
3. Confirm the assumption that a website should be optional for stores.
4. Confirm the tola value in section 13.

**Before M0, on this machine**

```powershell
# Install Node 26 LTS from https://nodejs.org, then:
npm install -g pnpm@12
# Start Docker Desktop and leave it running
```

No API keys are needed to begin: everything runs on mock adapters.

## Sources

**Versions:** npm registry queries on 2026-11-06.

**Official documentation**

- [Node.js releases](https://nodejs.org/en/about/previous-releases)
- [Next.js installation](https://nextjs.org/docs/app/getting-started/installation) and [internationalization](https://nextjs.org/docs/app/guides/internationalization)
- [NestJS 12 migration](https://docs.nestjs.com/migration-guide), [validation](https://docs.nestjs.com/techniques/validation) and [OpenAPI](https://docs.nestjs.com/openapi/introduction)
- [Prisma releases](https://github.com/prisma/prisma/releases)
- [PostgreSQL versioning](https://www.postgresql.org/support/versioning/)
- [BullMQ](https://docs.bullmq.io/)
- [Better Auth with Express](https://www.better-auth.com/docs/integrations/express) and [2FA](https://www.better-auth.com/docs/plugins/2fa)
- [SeaweedFS](https://github.com/seaweedfs/seaweedfs)
- [OWASP Top 10:2025](https://top10.owasp.org/2025/)
- [IANA RDAP bootstrap](https://data.iana.org/rdap/dns.json)

**Pakistan context (secondary sources; confirm with counsel)**

- [FBR AML guidance for DPMS](https://download1.fbr.gov.pk/Docs/2021821683329217AML-CFT_DPMSUpdatedJuly,2021.pdf)
- [ProPakistani on the August 2026 changes](https://propakistani.pk/2026/08/28/gold-dealers-in-pakistan-now-face-tougher-fbr-money-launderin-law/)
- [Chambers Data Protection & Privacy 2026: Pakistan](https://practiceguides.chambers.com/practice-guides/data-protection-privacy-2026/pakistan)
- [Arab News on the gold market and hallmarking](https://www.arabnews.pk/node/2624121)

**MinIO's status (secondary sources)**

- [Pinggy](https://pinggy.io/blog/minio_archived_self_hosted_s3_alternatives/)
- [It's FOSS](https://itsfoss.com/news/minio-moves-away-from-open-source/)
