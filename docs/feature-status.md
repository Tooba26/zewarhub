# Feature status

What works today, updated at the end of each milestone.

- **Working:** works end to end with real components.
- **Verified with mock:** works end to end, but an external provider is simulated.
- **Pending:** not built yet.

## Foundation (M0)

| Feature                                                  | Status                    | Evidence                                                                                                  |
| -------------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------- |
| Monorepo with separately deployable web, API and worker  | Working                   | Separate images run in Compose                                                                            |
| Local stack: PostgreSQL, Valkey, SeaweedFS, Mailpit      | Working                   | `pnpm stack:up`                                                                                           |
| ClamAV container                                         | Working                   | Used from M3: `docker compose --profile scan up -d clamav`, and the `test:clamav` suite                   |
| Object storage buckets                                   | Working                   | Credentials required since M3                                                                             |
| Environment validation, with production guard            | Working                   | Unit tests                                                                                                |
| Structured logging with secret redaction and request IDs | Working                   | Integration tests for request IDs                                                                         |
| RFC 9457 errors                                          | Working                   | Unit, integration and browser tests                                                                       |
| Deny-by-default route access                             | Working                   | Integration tests. Public routes are on a reviewed list                                                   |
| Versioned API with OpenAPI docs                          | Working                   | Integration tests. Closed in production mode                                                              |
| Health checks on web, API and worker                     | Working                   | Integration and browser tests; Compose health checks                                                      |
| Outbox, queue and worker pipeline                        | Working                   | Integration tests and `pnpm job:ping`                                                                     |
| Non-owner application database role                      | Working                   | Integration test                                                                                          |
| CI pipeline                                              | **Not yet run on GitHub** | No remote exists. Locally: all check commands, secret scan and workflow lint pass                         |
| Web, API, worker and migrate images                      | Working                   | Rebuilt together; stack healthy, job ping and 8 browser tests pass; migrations apply to an empty database |
| `/api` errors when the API is down                       | Working                   | Fixed in M2: the web API client turns any non-JSON failure into a "service unavailable" problem           |

## Identity and access (M2)

| Feature                                                          | Status                                     | Evidence                                                                                                                                                         |
| ---------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-up with email verification                                  | Working                                    | Integration tests; browser test reads the link from Mailpit                                                                                                      |
| Sign-in, sign-out, sessions checked on every request             | Working                                    | Integration and browser tests                                                                                                                                    |
| Password reset by email, other sessions ended                    | Working                                    | Integration and browser tests                                                                                                                                    |
| argon2id password hashing                                        | Working                                    | Integration test checks the stored hash                                                                                                                          |
| Breached-password check                                          | **Verified with mock**                     | Development and tests use an offline list. The real Have I Been Pwned check is unit-tested against a fake service. It needs no key, but has not been called live |
| Two-step verification (TOTP and backup codes), encrypted secrets | Working                                    | Integration and browser tests, including the sign-in challenge                                                                                                   |
| Phone verification by text code                                  | **Verified with mock**                     | Texts go to Mailpit. No SMS provider exists yet, and one needs an account and API key                                                                            |
| Rate limits per IP and per account, in Valkey                    | Working                                    | Integration tests, including a forged client address                                                                                                             |
| Cross-site request protection, including sign-in                 | Working                                    | Integration test                                                                                                                                                 |
| Emails in English and Urdu                                       | Working                                    | Integration test reads the delivered mail                                                                                                                        |
| Audit log, append-only for the application                       | Working                                    | Integration test: the app role cannot update or delete                                                                                                           |
| Stores, role presets and permissions                             | Working                                    | Integration and browser tests                                                                                                                                    |
| Staff invitations                                                | Working                                    | Integration and browser tests, two accounts                                                                                                                      |
| Row-level security and cross-tenant protection                   | Working                                    | Every store route tested automatically; database-level proofs (ADR 0004)                                                                                         |
| Platform staff path, two-step verification required              | Working                                    | Integration test. There is no staff web interface until M4                                                                                                       |
| First admin by command line                                      | Working, not run against a real deployment | \`grant-platform-role\` script. No automated test calls the script itself                                                                                        |
| Log redaction of credentials                                     | Working                                    | Unit test                                                                                                                                                        |

## Storage and documents (M3)

| Feature                                                    | Status                  | Evidence                                                                                    |
| ---------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------- |
| Uploads straight to a quarantine bucket, with signed forms | Working                 | Integration and browser tests against real SeaweedFS                                        |
| Real type check from file contents                         | Working                 | Unit, integration and browser tests                                                         |
| Malware scanning with ClamAV                               | Working                 | Real ClamAV suite detects EICAR. Development and the main suites use an EICAR-only stand-in |
| Files stay pending when the scanner is down                | Working                 | Integration test                                                                            |
| Private storage, 60-second attachment-only links           | Working                 | Integration test, including expiry; browser download test                                   |
| Document access log, append-only                           | Working                 | Integration test                                                                            |
| Removing a document (red cross, with confirmation)         | Working                 | Integration and browser tests                                                               |
| Staff view of documents with a required reason             | Working                 | Integration test; staff case page from M4                                                   |
| Storage closed to unsigned requests                        | Working                 | Integration test                                                                            |
| Cleanup of abandoned uploads                               | **Pending**             | See ADR 0005                                                                                |
| Encryption at rest                                         | **Depends on provider** | Not available in local SeaweedFS                                                            |
| Gem-toned cards, collapsible side menu, count-up figures   | Working                 | Browser tests, including reduced motion                                                     |
| Forms safe before page scripts load                        | Working                 | Browser test with JavaScript off                                                            |

## Store application and review (M4)

| Feature                                                         | Status      | Evidence                                                                            |
| --------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------- |
| Multi-step application, saved per step with optimistic locking  | Working     | Integration and browser tests, English and Urdu                                     |
| Submit checks: fields, CNIC, checked documents, verified phone  | Working     | Integration test; browser test of the declaration                                   |
| Immutable submissions, one per submit                           | Working     | Integration test, including the database refusing updates and deletes               |
| Status workflow from the plan's table, people only              | Working     | Unit test of every pair and role; database trigger test; browser tests              |
| Review queue, case view, claim, information requests, decisions | Working     | Integration and browser tests through every status, in English and Urdu             |
| Internal staff notes, never shown to sellers                    | Working     | Integration and browser tests                                                       |
| Status emails to the owner, English and Urdu                    | Working     | Unit tests of every message; integration test of the outbox; browser test inbox     |
| CNIC and NTN encrypted (AES-256-GCM, key versions), blind index | Working     | Unit and integration tests                                                          |
| Staff reveal of a full CNIC with a reason, audited              | Working     | Integration test                                                                    |
| Conflict of interest: staff cannot review their own store       | Working     | Integration test                                                                    |
| Documents locked while an application is with ZewarHub          | Working     | Integration and browser tests                                                       |
| Two reviewers claiming at once: only one succeeds               | Working     | Integration test                                                                    |
| Re-encrypting old values after a key rotation                   | **Pending** | Old key versions keep decrypting; a re-encryption job is needed before removing one |
| Approved stores listing products                                | Working     | See the catalog section (M6)                                                        |

## Screening and safety (M5)

| Feature                                                                                      | Status                 | Evidence                                                                                                       |
| -------------------------------------------------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| Screening after each submission, and on staff request                                        | Working                | Integration tests; browser test of the queue and case                                                          |
| Matches: document file, photo fingerprint, CNIC/NTN, phones, email, website, Instagram, name | Working                | Integration test per kind; unit tests of normalising                                                           |
| Perceptual hash of identity photos (dHash, no external service)                              | Working                | Unit test with re-saved images; worker integration test                                                        |
| Risk reasons with the plan's points and evidence, versioned                                  | Working                | Unit test per rule; integration tests                                                                          |
| One owner's own stores do not count against them, except closed ones                         | Working                | Unit and integration tests                                                                                     |
| Screening cannot change a status                                                             | Working                | Lint rule, boundary test, and a maximum-risk integration test                                                  |
| Findings hidden from sellers, also by row-level security                                     | Working                | Integration test, including a direct database read as the store                                                |
| Website checks: HTTPS, domain age, ownership proof                                           | **Verified with mock** | Tests use rule-based fixtures. The live checker (RDAP, DNS, HTTPS) is built but has not run against real sites |
| Request forgery guard on website checks                                                      | Working                | Unit test of blocked address ranges                                                                            |
| Public store page; suspended stores shown as unavailable                                     | Working                | Integration and browser tests                                                                                  |
| Public reports with CAPTCHA and per-address limit                                            | **Verified with mock** | Mock CAPTCHA in tests. Turnstile is built but has not run with a real key                                      |
| Staff report queue; suspensions linked to reports                                            | Working                | Integration and browser tests                                                                                  |
| Appeals against rejection or suspension                                                      | Working                | Integration and browser tests, with the owner's email                                                          |
| Bank account (IBAN) matching                                                                 | **Pending**            | The rule exists; bank details are collected from M9                                                            |
| Product photos matching another store's (perceptual hash)                                    | Working                | Unit test of the rule; fingerprints written by the media pipeline (integration test)                           |
| Web image search                                                                             | **Pending**            | Needs a provider key                                                                                           |
| Re-screening other stores when a new match appears                                           | **Pending**            | Only the store being screened gets a new assessment; staff can run screening again                             |

## Catalog (M6)

| Feature                                                                                                                   | Status      | Evidence                                                                           |
| ------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------- |
| Products of three types, each with its own details (metal and purity, base material and plating, material and dimensions) | Working     | Integration and browser tests                                                      |
| Variants with store-unique SKUs (any case), prices in paisa, weights in milligrams with tola shown                        | Working     | Integration test; unit tests of conversions                                        |
| English and Urdu names and descriptions; categories in both languages                                                     | Working     | Browser tests in both languages                                                    |
| Collections and tags                                                                                                      | Working     | Integration test                                                                   |
| Drafts save as you type, refusing to overwrite someone else's newer change                                                | Working     | Integration test of stale versions; browser test                                   |
| Publishing blocked until the store is approved, by the API and by a database trigger                                      | Working     | Integration and browser tests                                                      |
| Publish checklist that links to what is missing                                                                           | Working     | Browser test                                                                       |
| Published products must stay complete                                                                                     | Working     | Integration test                                                                   |
| Unpublish, archive, restore, delete drafts                                                                                | Working     | Integration test                                                                   |
| Warnings for misleading words (karat claims on artificial jewellery, antique claims) in English and Urdu                  | Working     | Unit tests; integration test. Warnings never block                                 |
| Stock ledger: append-only, never below zero, the database refuses unledgered changes                                      | Working     | Integration tests, including concurrent updates and direct database writes         |
| Low-stock alerts by email, once per dip, to owners and managers in their language                                         | Working     | Integration test of re-arming; browser test with the real email                    |
| Every table holding store data has row-level security                                                                     | Working     | Integration test over the whole schema                                             |
| Product photos and AI disclosure in the publish checks                                                                    | Working     | Unit, integration and browser tests (M7)                                           |
| Tola size as a platform setting                                                                                           | **Pending** | Fixed at 11.664 g for display until metal rates in M10                             |
| Paging through the product list, 30 at a time                                                                             | Working     | The API pages with a cursor; the list links to the next 30 and back to the newest  |
| Reviewers seeing listing warnings                                                                                         | **Pending** | Warnings are computed for every product; a staff view of products is not built yet |

## Media, AI disclosure and CSV import (M7)

| Feature                                                                              | Status                 | Evidence                                                                        |
| ------------------------------------------------------------------------------------ | ---------------------- | ------------------------------------------------------------------------------- |
| Photo uploads straight to quarantine, checked for size, malware and real type        | Working                | Integration test with a real EICAR file and mislabelled files; ClamAV job in CI |
| Photos re-encoded to WebP in three sizes, with all metadata and hidden data removed  | Working                | Unit tests read the output back; integration test fetches each size             |
| Videos converted to 720p MP4 with a poster frame; over a minute refused              | Working                | Integration tests in CI, where ffmpeg is installed (skipped locally without it) |
| Order by drag and drop, with move buttons for the keyboard; first photo is the cover | Working                | Integration test; browser test                                                  |
| Alternative text in English and Urdu                                                 | Working                | Saved through the API; shown as the image's text                                |
| AI disclosure required on every upload, with nothing chosen in advance               | Working                | Contract and integration tests; browser test                                    |
| AI signals from Content Credentials, IPTC/XMP source type and AI tool names          | Working                | Unit tests with generated files; integration test                               |
| Content Credentials signature verification                                           | **Pending**            | Credentials are detected and read, not verified; the screens say so             |
| ML detection service                                                                 | **Verified with mock** | Port and mock in place; a provider (Hive or Sightengine) needs a key            |
| Mismatch warning for the seller and a dispute for staff; nothing blocked             | Working                | Integration and browser tests                                                   |
| Staff uphold (correcting the disclosure) or dismiss, with a reason; decisions final  | Working                | Integration test including the database trigger; browser test                   |
| Published products keep at least one photo                                           | Working                | Integration test                                                                |
| CSV import: checked first, per-row report, saved on confirmation                     | Working                | Contract unit tests; integration and browser tests                              |
| Import idempotent by SKU and safe to repeat after an interruption                    | Working                | Integration test imports the same file twice and commits twice                  |
| Downloadable file of rows with problems, safe from spreadsheet formulas              | Working                | Unit and integration tests                                                      |
| Attaching photos during CSV import                                                   | **Pending**            | By design photos are added in the editor afterwards (plan section 7)            |
| Cleanup of abandoned media uploads                                                   | **Pending**            | As for documents (ADR 0005)                                                     |

## Orders, analytics and exports (M8)

| Feature                                                                         | Status      | Evidence                                                                                 |
| ------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------- |
| Order model: customers, orders, payments, store orders, items, refunds          | Working     | Migration with constraints and a refund trigger; integration tests                       |
| Stores read only their own sales; nobody in a store can write them              | Working     | Integration tests against row-level security                                             |
| Revenue, orders, average order, new and returning customers, items, refunds     | Working     | Integration test against hand-calculated figures, including a time-zone boundary         |
| Best sellers by quantity and by sales; most demanded with weights shown         | Working     | Integration test; browser test                                                           |
| Store-local days, with comparison to the previous period                        | Working     | Integration test (a 23:30 Karachi sale counts on that day)                               |
| Daily rollups, rebuilt in SQL, with the dashboard reading only those            | Working     | Integration test: rebuilding again gives the same totals; totals match the raw rows      |
| Charts by day, week or month, with a table view; date presets and custom ranges | Working     | Browser tests in English and Urdu with accessibility checks                              |
| Demo data generator (`seed:demo`), repeatable, never mixed with real data       | Working     | Integration tests; refused in production and without priced products                     |
| "Demo data" banner; empty state when there is no data                           | Working     | Integration and browser tests                                                            |
| CSV exports (orders, daily totals) streamed in batches, formulas escaped        | Working     | Integration tests read the files back                                                    |
| PDF summary in English and Urdu (right to left, Noto Naskh)                     | Working     | Unit tests for the text ordering; files inspected by eye; browser test downloads the PDF |
| Exports expire; download links short-lived and logged                           | Working     | Integration test for refusal after expiry and file deletion                              |
| Native review of the Urdu report wording                                        | **Pending** | To add to the Urdu review sheet                                                          |
| Ledger entries and payouts                                                      | **Pending** | Arrive with checkout, after Phase 1                                                      |
| Rebuilding rollups when real sales or demand arrive                             | **Pending** | Nothing writes real rows yet; checkout and public pages (M10) will rebuild their days    |

## AI assistant, summaries, suggestions and forecast (M9)

| Feature                                                                                       | Status                 | Evidence                                                                                 |
| --------------------------------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------- |
| Provider port, Claude adapter (official SDK, refusal fallbacks), deterministic mock           | **Verified with mock** | Adapter unit tests; a real reply needs `ANTHROPIC_API_KEY` and `AI_PROVIDER=anthropic`   |
| Assistant answers only through seven read-only tools; no write tools                          | Working                | Unit and integration tests                                                               |
| Store taken from the session, never from the model; extra inputs such as a store ID refused   | Working                | Unit test; integration test asks for another store's figures                             |
| Every number in an answer checked; one rewrite, then the real figures instead                 | Working                | Unit tests for the checker; integration tests with invented figures, in English and Urdu |
| Figures shown as structured tables beside the words, demo data labelled                       | Working                | Browser tests                                                                            |
| Seller text in tool results treated as data, shortened                                        | Working                | Integration test with an instruction hidden in a product title                           |
| Conversations private to their author within the store                                        | Working                | Integration test                                                                         |
| Written summary of an analytics period, with the same checks                                  | Working                | Integration and browser tests                                                            |
| Forecast from a deterministic method in code, labelled with the method                        | Working                | Unit test of the method; integration test that it repeats exactly                        |
| Content suggestions (titles, descriptions, tags, Urdu) as drafts the seller uses or dismisses | Working                | Integration and browser tests                                                            |
| Daily request limit per store; tokens and cost recorded for every call                        | Working                | Integration tests; usage rows cannot be changed                                          |
| AI switched off with `AI_PROVIDER=none`                                                       | Working                | Integration test                                                                         |
| Native review of the Urdu prompts and screens                                                 | **Pending**            | To add to the Urdu review sheet                                                          |

## Trust and pricing (M10a)

| Feature                                                                               | Status      | Evidence                                                            |
| ------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------- |
| Tola as a platform setting (default 11.664 g) and allowed rate age, audited           | Working     | Integration test; admin page                                        |
| Metal rates entered per gram or per tola by admins; a history that is never edited    | Working     | Integration tests, including the database refusing edits            |
| Live rates feed                                                                       | **Pending** | Rates are entered by hand, the plan's development default           |
| Formula price per fine-jewellery variant, in exact paisa                              | Working     | Unit tests against hand calculations; integration and browser tests |
| Editor saves keep the rule price; weight, metal or purity edits recalculate it        | Working     | Integration test                                                    |
| Every calculation stored; prices follow a new rate in the background                  | Working     | Integration test                                                    |
| Stale rates freeze prices; one email per store per stale rate                         | Working     | Integration test                                                    |
| Certificates and hallmarks with seller, document-reviewed and issuer-confirmed levels | Working     | Integration test (uploads through the scan pipeline); browser test  |
| Staff review queue with the audited document link                                     | Working     | Integration test                                                    |
| Returns and delivery policies                                                         | Working     | Integration and browser tests                                       |
| Trust score over the criteria that apply, with snapshots on change and hourly refresh | Working     | Unit tests of the scoring; integration and browser tests            |
| Public store and product pages showing the score, policies and certificates           | **Pending** | M10b                                                                |

## Public pages and enquiries (M10b)

| Feature                                                                                         | Status      | Evidence                                                                       |
| ----------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------ |
| Public store page with trust score, policies and paged products                                 | Working     | Integration and browser tests                                                  |
| Public product page: gallery, details, stock, AI disclosure per photo, certificates with levels | Working     | Integration and browser tests, English and Urdu                                |
| Only approved stores and published products; nothing from another store                         | Working     | Integration tests                                                              |
| Enquiry form with CAPTCHA, per-address limit and email or phone required                        | Working     | Integration and browser tests                                                  |
| Enquiries tab for the store; email to owners and managers without the customer's details        | Working     | Integration and browser tests                                                  |
| Views counted once per visitor per day, flushed to analytics every five minutes                 | Working     | Integration test from page view to the analytics summary                       |
| Wishlists                                                                                       | **Pending** | Need customer accounts, after Phase 1                                          |
| Public bucket and CDN for media                                                                 | **Pending** | Media is served through short-lived signed links; a CDN is a deployment choice |
| Readable store addresses (slugs)                                                                | **Pending** | Pages use store IDs, as in M5                                                  |

## Hardening and release (M11)

| Feature                                                                      | Status      | Evidence                                                                     |
| ---------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------- |
| Security review of the whole codebase, schema and deployment                 | Done        | [Security review](security-review.md); checks kept as `security.int.spec.ts` |
| Row-level security on every table with store data; app role cannot bypass it | Working     | Integration test over the live schema                                        |
| Per-address limit on public page reads, with a calm notice                   | Working     | Integration test; load smoke test                                            |
| Visitor address and browser passed from server-rendered pages to the API     | Working     | Checked by hand (two browsers count as two views); load smoke test           |
| Backup and **tested restore**                                                | Working     | `scripts/restore-drill.sh`, run in CI after the browser tests                |
| Load smoke test with latency and error thresholds                            | Working     | `scripts/load-smoke.mjs`, run in CI; 117 ms worst p95 locally                |
| Job replay after Valkey data loss                                            | Working     | `outbox:replay`, dry run by default, audited                                 |
| Deployment from a clean checkout                                             | Working     | CI end-to-end job starts from a fresh checkout every time                    |
| Operations runbook and release checklist                                     | Done        | [Operations runbook](operations.md)                                          |
| Independent penetration test                                                 | **Pending** | Recommended before launch                                                    |

## Light local setup (M12)

| Feature                                                 | Status    | Evidence                                                 |
| ------------------------------------------------------- | --------- | -------------------------------------------------------- |
| Whole stack on Windows without Docker (`pnpm local:up`) | Working   | Measured 880 MB for everything; 330 MB for services only |
| Pinned, checksum-verified downloads, no admin rights    | Working   | `scripts/local/services.mjs`                             |
| Integration tests on native services, isolated per run  | Working   | Full suite passes locally; CI keeps containers           |
| Browser tests against the local stack                   | Working   | Admin commands run against the local build               |
| Compose stack, ClamAV, restore drill, load smoke test   | Unchanged | CI on every pull request                                 |

## Customer accounts (M13)

| Feature                                                                                                  | Status  | Evidence                                                                               |
| -------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------- |
| Customer area at `/account`: name and language, shortcuts, link to open a store                          | Working | Browser test `customers.spec.ts`, English and Urdu (right-to-left), axe                |
| Delivery addresses (up to 10, always exactly one default, +92 mobile)                                    | Working | Integration test `customers.int.spec.ts`; browser test                                 |
| Save a piece from a product page; saved pieces list with off-sale handling                               | Working | Integration test; browser test (signed-out visitor signs in and saves it)              |
| Saved looks: name, note, up to 12 saved pieces (outfit matching fills in M15)                            | Working | Integration test; empty state in the browser test                                      |
| Download your data (JSON): details, sign-ins, addresses, saved items, orders                             | Working | Integration and browser tests; audited                                                 |
| Delete your account: typed DELETE, sign-in within 10 minutes; orders kept                                | Working | Integration test (stale sign-in refused, store owners refused); browser                |
| Separate sign-in: customers at `/sign-in` and `/sign-up`, sellers at `/sell/sign-in` and `/sell/sign-up` | Working | Browser tests: each portal's email, reset and two-step links return to its own sign-in |
| Buyer home page at `/`: newest pieces from every checked store, filters, loads as you scroll             | Working | Integration test (feed, paging, filter); browser test                                  |
| Seller page at `/sell`, reached from "Want to be a seller?" links on the buyer pages                     | Working | Browser test, with accessibility checks                                                |
| Separate menus for buyers (shop, cart, sign in) and sellers (seller sign-in, open a store)               | Working | Browser test                                                                           |
| Add to cart and Buy now; signed-out buyers sign in or sign up first, then return to finish               | Working | Integration test; browser test (new buyer signs up, lands in cart)                     |
| Cart grouped by store with today's prices and stock; checkout shown as coming soon (M17)                 | Working | Integration test (stock, wrong option, limits, other customers)                        |
| Customers can't reach any store's data or staff tools                                                    | Working | Integration test (routes and PostgreSQL row-level security); browser test              |
| Stores and platform staff can't read customers' lists, even on the staff path                            | Working | Integration test as the application role                                               |
| Sign-in and security page for customers (2FA, phone, password, sessions)                                 | Working | Same cards as the seller area                                                          |
| Urdu text for the customer area                                                                          | Draft   | Needs the native Urdu review, like the rest                                            |

## Style profiles (M14)

| Feature                                                                                                                          | Status  | Evidence                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------- |
| Profile for every jewellery piece: pieces, metal tone, style, heaviness, necklace length, earring type, occasions, stone colours | Working | Indexed columns (GIN on lists) in `product_style_profiles`, row-level security per store          |
| Drafted on the AI queue when a piece is published, changed while live, or gets a new photo                                       | Working | Integration test `style.int.spec.ts` (publish, then edit adds jhumkay)                            |
| Colours measured from the photos in CIELAB: background removed, clustered, named; CIEDE2000 for comparisons                      | Working | Unit tests against the published CIEDE2000 reference pairs; integration test with a real photo    |
| Rules read the seller's details (category, metal, plating, English and Urdu keywords), so profiles exist with AI off             | Working | Unit tests; labelled set: rules alone at 100% on 30 text cases                                    |
| The model fills a strict schema with a confidence per field; under 60% it is not used                                            | Working | Unit tests with the mock; the real model is untested until a key is supplied                      |
| Seller sees every field's source (AI and how sure, details, photos, set by you) and corrects with chips                          | Working | Browser test in `products.spec.ts`; axe                                                           |
| A field the seller set is never overwritten by a later draft; they can hand it back                                              | Working | Integration test (redraft keeps it, release refills it, stale editor refused)                     |
| Unchanged pieces are not drafted again; failures fall back to rules and measured colours                                         | Working | Integration test; AI usage recorded as `style_profile`                                            |
| Backfill for existing products, dry run first                                                                                    | Working | `profiles:backfill`; audited                                                                      |
| Evaluation set and scorer                                                                                                        | Partial | 30 labelled text cases in CI. The photo set (about 100 real photos) and a live run need the owner |
| Urdu text for the style panel                                                                                                    | Draft   | Needs the native Urdu review                                                                      |

## Outfit matching (M15a)

| Feature                                                                                                                                         | Status      | Evidence                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------- |
| `/match` page: show a photo or describe the dress, with occasion, budget and where jewellery will be worn                                       | Working     | Browser test `outfits.spec.ts` (description path); axe in English and Urdu                   |
| Photo check before any model call: blurred, dark, too small or unreadable photos are turned away with a tip                                     | Working     | Unit tests; integration test `outfits.int.spec.ts` with real images                          |
| Photo is shrunk in the browser, scanned, re-encoded without camera details and kept in private storage                                          | Working     | Integration test (WebP served by a short-lived link; nothing left in quarantine)             |
| Dress read into fixed vocabularies with a confidence per field; unsure fields are "not visible", never guessed                                  | Working     | Unit tests with the mock; the real model is untested until a key is supplied                 |
| Colours measured in CIELAB from the parts of the photo the model located (dress, dupatta, border)                                               | Working     | Integration test: maroon dress and green dupatta measured from pixels, not from the words    |
| Asks the customer when the words or the model's colour name disagree with the measured colour                                                   | Working     | Unit and integration tests                                                                   |
| Nothing is matched until the customer confirms what was understood; their corrections always win                                                | Working     | Integration test (no match row before confirming)                                            |
| Candidates from SQL: published, approved store, in stock, within budget; scored by tested rules (colour, metal, neckline and balance, occasion) | Working     | 30 unit tests; integration test leaves out sold-out, unpublished and over-budget pieces      |
| No more than two pieces from one store in the top ten                                                                                           | Working     | Unit test                                                                                    |
| The model's final pick may only use candidate IDs; invented pieces, doubled places and sentences with figures not in the data are dropped       | Working     | Unit tests; with AI off the rules' looks and reasons are shown                               |
| Prices and stock are read fresh every time a match is shown                                                                                     | Working     | Integration test (sold-out piece disappears, new price shows)                                |
| Works without an account: CAPTCHA, 3 a day per address, 20 a day per customer, a daily cap for the whole site                                   | Working     | Integration test; `OUTFIT_DAILY_LIMIT`                                                       |
| An outfit belongs to the browser or customer that made it; stores and staff cannot read it                                                      | Working     | Integration test as the application role (row-level security); only the key's hash is stored |
| Signing in with the browser's key moves the outfit into the account; a look can then be saved                                                   | Working     | Integration test                                                                             |
| Photos deleted after 24 hours unless a saved look keeps them; outfits made without an account go entirely                                       | Working     | Integration test of the clean-up job                                                         |
| Delete at once; outfits are in the data export and removed with the account                                                                     | Working     | Integration tests                                                                            |
| Evaluation on real dress photos against the plan's thresholds                                                                                   | Not started | Needs about 100 photos from the owner and approval of the model cost                         |
| Try-on preview, styled board, seller cut-out tool                                                                                               | Not started | M15b                                                                                         |
| Urdu text for the match page                                                                                                                    | Draft       | Needs the native Urdu review                                                                 |

## Try-on preview (M15b)

| Feature                                                                                                                                        | Status      | Evidence                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Skin undertone the customer may choose (warm, cool, neutral) steers the metal tone; it is never read from a photo                              | Working     | Unit tests (decides with no metallic work, only nudges with it); integration test keeps it on the confirmed outfit                                                   |
| Try-on image per piece: a cut-out with its real size, kept in `try_on_assets`, one per piece                                                   | Working     | Integration test `try-on.int.spec.ts`; row-level security per store                                                                                                  |
| Seller's tool cuts the piece out of a photo in the browser (plain backgrounds), with a slider and a preview before anything is sent            | Working     | Unit tests of the cut-out; browser test `try-on.spec.ts`                                                                                                             |
| Upload is scanned, must really be a cut-out, is trimmed to the piece and re-encoded; anything else is turned away with a reason                | Working     | Unit and integration tests (uncut photo, empty image, too small, not an image)                                                                                       |
| "Try it on" appears on product pages and match results only for pieces that have a ready image                                                 | Working     | Integration test (none before, none after rejection or removal); browser test                                                                                        |
| Photo of the customer: face points found by a model that runs in the browser; earrings, tikka and necklace drawn at real size against the iris | Partial     | Geometry unit-tested with made-up face points. The browser test proves the model loads and runs (a photo with no face). Not yet checked against photos of real faces |
| Live camera: pieces follow the face                                                                                                            | Partial     | Same code path as the photo; not covered by a browser test (no camera in CI)                                                                                         |
| Customer can drag, nudge with buttons, resize and reset each piece                                                                             | Working     | Browser test (buttons and size); unit test of picking a piece                                                                                                        |
| Styled board: dress photo with the pieces beside it at one scale, saved as a picture                                                           | Working     | Unit test of the layout; browser test saves the picture                                                                                                              |
| Nothing is uploaded for the try-on; the model and its runtime are served from this site                                                        | Working     | Model committed under `apps/web/public/mediapipe`; camera and WebAssembly are allowed on `/try-on` only (unit test of the headers; browser test checks the header)   |
| Every preview says "Approximate preview: size and colour may differ."                                                                          | Working     | Browser test                                                                                                                                                         |
| Bangles and rings on hands                                                                                                                     | Not started | Later, with hand landmarks, as the plan says                                                                                                                         |
| Urdu text for try-on                                                                                                                           | Draft       | Needs the native Urdu review                                                                                                                                         |

## Later milestones

| Milestone | Feature area                                                        | Status              |
| --------- | ------------------------------------------------------------------- | ------------------- |
| M1        | Design system, English and Urdu shell, design preview pages         | Approved 2026-11-08 |
| M2        | Accounts, 2FA, roles, row-level security, audit                     | Approved 2026-11-08 |
| M3        | Uploads and private documents                                       | Approved 2026-11-09 |
| M4        | Store application and admin review                                  | Approved 2026-11-09 |
| M5        | Screening, risk scoring, reports, suspensions, appeals              | Approved 2026-11-10 |
| M6        | Catalog for all three product types                                 | Approved 2026-11-11 |
| M7        | Media pipeline, AI disclosure, CSV import                           | Approved 2026-11-14 |
| M8        | Order model, analytics, exports                                     | Approved 2026-11-14 |
| M9        | AI assistant and content suggestions                                | Approved 2026-11-14 |
| M10       | Public store and product pages, trust score, enquiries, metal rates | Approved 2026-11-17 |
| M11       | Hardening, restore drill, release rehearsal                         | Approved 2026-11-15 |
| M12       | Local setup without Docker                                          | Approved 2026-12-02 |
| M13       | Customer accounts, addresses, saved pieces and looks, export/delete | Approved 2026-12-04 |
| M14       | Style profiles for jewellery                                        | Approved 2026-12-08 |
| M15a      | Outfit analysis and matching                                        | Approved 2026-12-08 |
| M15b      | Try-on preview, styled board, seller cut-out tool                   | Approved 2026-12-09 |
