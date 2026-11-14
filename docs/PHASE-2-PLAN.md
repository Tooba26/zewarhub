# ZewarHub Phase 2: Architecture and Delivery Plan

**Status:** Draft for the owner's approval.
**Date:** 2026-11-15
**Scope:** Customers can find, style, buy and pay; sellers fulfil orders and get paid. Phase 2 adds three things on top of Phase 1:

1. **A local setup without Docker**, so development fits this machine's memory.
2. **AI outfit matching and try-on:** a customer gives a photo or description of their dress, gets matching jewellery that is actually in stock, and can see a preview of it with that dress.
3. **Commerce:** customer accounts, storefront and search, cart, checkout, payments, orders, shipping, payouts and reviews.

Milestones continue from Phase 1, so Phase 2 runs from **M12 to M22**. The Phase 1 rules still hold: one milestone at a time, each approved by the owner before merge, and anything tested only against a mock is reported as **"verified with mock"**.

## 1. Inputs and starting point

### Your decisions (2026-11-15)

- The direction of Phase 2 (customers buy, sellers get paid) is approved.
- **Use an alternative to Docker locally**, because Docker takes too much memory.
- **Add AI outfit matching:** from a photo or description of a dress, suggest matching jewellery that is available. The photo or description must be analysed carefully.
- **Add a try-on preview** of how the jewellery looks with that dress.

### What the inspection found

- **Memory.** The machine has 16 GB. With the ZewarHub stack stopped, Docker Desktop's Linux VM (`vmmemWSL`) still held about 0.9 GB, and only 0.9 GB of RAM was free. Building images adds large spikes, and the ClamAV container alone needs about 1.2 GB for its signatures.
- **The app doesn't need Docker to run.** The API, worker and web app are ordinary Node processes. Development already defaults to the `eicar-only` malware scanner, the mock CAPTCHA and the mock AI provider, so ClamAV isn't needed locally.
- **The catalogue doesn't yet describe how a piece looks.** Products record metal, purity, weight, stones, plating, material and category (necklaces, earrings, bangles, maang tikka and so on). They don't record colour, style (kundan, polki, oxidised and so on), heaviness, necklace length or occasion. Matching needs those, so M14 adds them.
- **Checkout tables already exist.** `customers`, `orders`, `store_orders`, `payments`, `refunds`, `store_ledger_entries`, `payouts` and the `reserved` stock column were built in M8, and seed data uses them. Phase 2 fills them with real `CHECKOUT` data.

## 2. Local development without Docker (M12)

### Approach

Run every service as a native Windows program with no virtual machine, and run the app with `pnpm`, not as images.

| Service          | Today (Docker)      | Phase 2 local                                                                                                                     | Memory at rest (target) |
| ---------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| PostgreSQL       | `postgres:18` image | **Official PostgreSQL 18 Windows binaries (zip)**, no installer, data folder in the repo's ignored `.local/`                      | about 60–120 MB         |
| Valkey           | `valkey` image      | **Memurai Developer** (native Windows, Redis-compatible), or Valkey in a tiny Alpine WSL distro if Memurai fails the BullMQ tests | about 10–40 MB          |
| Storage          | SeaweedFS image     | **SeaweedFS `weed.exe`** (`weed mini`, S3 enabled)                                                                                | about 60–100 MB         |
| Email            | Mailpit image       | **`mailpit.exe`**                                                                                                                 | about 20 MB             |
| ClamAV           | ClamAV image        | **Not run locally** (`eicar-only`, as today). CI still tests real ClamAV                                                          | 0                       |
| API, worker, web | built images        | `pnpm` processes from a production build (`node dist/...`, `next start`); dev mode only for the app you are editing               | about 600–900 MB in all |

**Target:** the whole stack under **about 1.5 GB**, against about 3–4 GB today with Docker Desktop, and no image builds.

### What gets built

- `scripts/local/setup.ps1`: downloads exact, pinned versions with checksums into `.local/bin`, initialises the database with the same roles (`zewar_owner` and the app role), and creates the buckets. Run once.
- `pnpm local:up` / `pnpm local:down` / `pnpm local:status`: start and stop the services and the app in the background, with logs in `.local/logs`, and wait for `/health/ready`. `local:up --services` starts only the services, for `pnpm dev`.
- PostgreSQL is tuned for a small machine (`shared_buffers=128MB`, few connections). Its extensions (`pg_trgm`, `citext` and the others) ship in the Windows zip.
- **Local integration and browser tests run against these services.** Testcontainers needs Docker, so an `INTEGRATION_SERVICES=local` switch points the tests at the native services, with a throwaway database and key prefix for each run.
- **CI keeps Docker.** It runs on GitHub's machines, not yours, and it keeps proving that the Compose deployment and real ClamAV work. Production deployment is unchanged.

**Valkey on Windows is the one risk.** BullMQ officially tests only Redis, Valkey and Dragonfly. Memurai is Redis-based but not on BullMQ's list, and Garnet is reported to fail with BullMQ. M12 starts by running the queue tests against Memurai; if any fail, it falls back to Valkey in an Alpine WSL distro capped at 256 MB. Memurai's free Developer edition has licence limits, and you check those before adopting it.

**Exit proof:** with Docker Desktop quit, `pnpm local:up` brings everything to healthy, the integration and browser tests pass locally, and memory is measured and reported.

## 3. AI outfit matching (M14–M15)

### What the customer sees

1. On "Match my outfit", they **upload a photo** of the dress (worn, on a hanger or laid flat), **describe it**, or both. They can also give a budget, the occasion (mehndi, barat, walima, Eid, party, everyday) and which pieces they want (full set, earrings only and so on).
2. **They see what the AI understood before any matching:** dress type, a palette of measured colours, the colour of the embroidery or zari, how heavy the work is, the neckline and the occasion. Each item is an editable chip, so they can fix a mistake ("the dupatta is mint, not grey"). Anything the AI couldn't see says so instead of guessing.
3. **Matches:** in-stock pieces from approved stores, grouped as complete looks (for example necklace, earrings and tikka) and single pieces, each with a plain reason ("Emerald drops pick up the green in your dupatta border; antique gold suits the heavy zari"). The price is the live price, and "Try it on" opens the preview.

### How the analysis is made accurate

"Analysed properly" is designed in, not left to one model call:

1. **Photo quality first.** The browser shrinks the photo to at most 1568 px. The server runs it through the existing upload pipeline (type check, malware check, re-encode, and removal of location and other metadata). Then sharp measures size, sharpness and brightness. A blurry, dark or tiny photo gets a specific retake tip instead of a weak answer.
2. **Structured vision analysis.** Claude (`claude-opus-5-5`) reads the photo and the description and fills a strict schema. It isn't asked for free text. The schema covers:
   - whether there is a garment at all;
   - dress type, from a Pakistani taxonomy: shalwar kameez, kurta, anarkali, lehenga choli, sharara, gharara, saree, maxi or gown, abaya, western;
   - **where each part is** in the image: kameez, dupatta, border;
   - colour names by role (base, accent, embroidery, dupatta);
   - metallic work (gold zari, silver, copper, none), embellishment type and density, neckline, sleeves, fabric, style family and occasion;
   - **a confidence for every field, and "not visible" as a valid answer.**
3. **Colours are measured, not guessed.** For each region the model located, the API takes the actual pixels and finds the dominant colours in CIELAB. This is cheap: about 160 px a side. The measured colours drive matching. When the model's colour name and the measured colour disagree, or the photo and the description disagree ("you said maroon; the photo looks rust"), the customer is asked which is right.
4. **The customer confirms.** Matching runs on the confirmed profile, never on an unreviewed guess.
5. **Tested against real outfits.** An evaluation set of at least 100 labelled outfit photos (from you or licensed, covering bridal, formal, casual, light and dark, and phone photos in poor light) measures accuracy per field. Launch thresholds:
   - dress type 95%;
   - main colour within ΔE 10 in 95% of photos;
   - zari colour 90%;
   - neckline 85%, or "not visible".

   CI tests the logic with the mock provider. The live evaluation costs money, so it runs only with your approval.

### How matches are chosen

Matching is **deterministic first, AI second**, so it scales, can be explained and never invents a product:

1. **Style profiles for every piece (M14).** Each published jewellery product gets the same kind of structured profile:
   - piece types;
   - metal tone: yellow, rose, white, antique or oxidised;
   - stone and enamel colours, measured from the product photos the same way;
   - style family: kundan, polki, jadau, meenakari, temple, pearl, oxidised or tribal, contemporary, minimal;
   - heaviness, necklace length (choker to rani haar), earring type (studs, jhumkay, chandbali and so on) and occasions.

   Claude drafts the profile from the seller's details and photos on the AI queue when a product is published or changed. **The seller sees it and can correct it**, and a corrected field is never overwritten. Profiles are ordinary indexed columns, so customers can also filter by them in search (M16).

2. **Candidates in SQL.** Published, approved store, in stock, within budget, the wanted piece types, and not frozen for a stale metal rate. Indexed, and capped at about 200 rows.
3. **Scoring in code.** Each rule is a small tested function:
   - colour harmony (echoing an accent colour, a classic contrast, or neutral), using CIEDE2000 distances between stone and dress colours;
   - metal tone against the zari (gold zari goes with yellow or antique gold and kundan; silver work goes with silver, white or oxidised);
   - heaviness balance with the neckline (a high neck with heavy work leans to statement earrings and no necklace; a V-neck to a pendant; a boat neck to a choker);
   - occasion and style family.

   No more than two pieces from one store appear in the top ten, so large stores can't crowd out the rest.

4. **AI final pick and reasons.** Claude gets the confirmed outfit profile and the top 30 candidates (profiles only, no seller text) and assembles looks and reasons. It may only use candidate IDs, and the existing number check rejects any price or figure that isn't in the data. If the AI fails, the scored list is shown with rule-based reasons.

### Privacy and safety

- **Outfit photos are deleted after 24 hours** unless the customer saves the look. They are never used for training. A customer can delete them at once.
- **No inferences about the person:** no face recognition, and no guessing of skin tone, body shape, age or religion. A customer can choose a skin undertone (warm, cool, neutral) themselves if they want it considered. The photo screen suggests cropping to the dress.
- Guests can match with a CAPTCHA and a per-address daily limit; signed-in customers get a higher limit. There are global daily cost caps, and results are cached by photo hash.
- Seller text and photo content are treated as data, never as instructions, as in M9.

### Cost estimate

At Opus 5.5 prices ($4 / $20 per million tokens), one analysis (about 3,000 input tokens including the image and about 800 output) plus the final pick (about 6,000 and 1,500) comes to **about $0.08, roughly Rs 22, per match**. Product profiles are a one-off of about $0.02 per product. The evaluation shows whether Sonnet 5.5 at half the price is accurate enough for the final pick; the analysis stays on Opus unless the evaluation says otherwise.

## 4. Try-on preview (M15)

**Recommended: an honest preview in the browser, on the customer's own device.**

- **Photo of someone wearing the dress, or live camera:** MediaPipe's face and pose landmark models find the ears, chin, forehead, neck and shoulders. Earrings, tikka and necklace are drawn on, sized from the product's real measurements, using the iris (about 11.7 mm across) as the ruler. Bangles and rings follow later with hand landmarks. The customer can drag and resize a piece if placement is off.
- **Dress-only photo (hanger or flat):** a **styled board** puts the dress and the chosen pieces side by side at true relative size, ready to save or share.
- **Nothing is uploaded for the try-on.** The models (a few MB) load only on the try-on page.
- **Try-on images:** each piece needs a clean front view with a transparent background. Sellers get a tool, also in the browser, that cuts the piece out of a product photo for them to confirm. Products without one simply show no "Try it on" button.
- Every preview is labelled **"Approximate preview: size and colour may differ."**

**Not recommended for Phase 2: AI-generated try-on photos.** They look more real, but image generators redraw the jewellery and can change stones, colours and detail. For gold and gemstones that misrepresents the product, which contradicts the trust work of Phase 1. They would also send customers' faces to another provider and cost money per image, and Claude doesn't generate images. The design leaves a port for one later.

## 5. Commerce

### Customer accounts (M13)

Sign-up and sign-in reuse Phase 1 accounts (customers are users with no store membership), plus addresses, wishlist, saved looks and order history. This milestone also adds **customer data export and account deletion** (Phase 1's P5), which matters once customers exist. Seller and customer areas stay separate.

### Storefront and search (M16)

- A marketplace home page, category pages, and search across stores with filters: type, metal, purity, style, colour, occasion, price and city.
- Search uses PostgreSQL full-text search and trigram matching for misspellings, and Urdu titles are searched too. There is no separate search engine to run.
- The Phase 1 store and product pages are polished.
- The per-address limits from M11 carry over.

### Cart and checkout (M17)

- One cart can hold several stores' items and becomes one order with one sub-order per store, as the M8 model expects.
- **Stock is reserved** in the ledger (`reserved`) when checkout starts and released after 15 minutes or on failure.
- **The price is fixed at checkout** from the current metal rates, and the customer sees and accepts any change since they added the item.
- Order totals use exact paisa arithmetic, as in M10a.

### Payments and refunds (M18)

- A `PaymentProvider` port, like the AI port. It has a mock for development and an adapter for the partner you choose (in Pakistan, for example Safepay, PayFast, JazzCash, Easypaisa or a bank gateway). Card details never touch ZewarHub.
- Webhooks are signature-checked and idempotent, and payments are reconciled daily against the partner's report. Refunds go through the same port.
- **Cash on delivery** only if you choose it, with an order value limit.
- **Due diligence for jewellers:** cash sales at or above the Rs 2 million threshold (section 13 of the Phase 1 plan) trigger the required customer checks before the order can proceed, subject to legal advice.

### Orders, shipping and returns (M19)

- Sellers move each sub-order through accepted, packed, shipped (courier and tracking number) and delivered. Cancellation and return requests have clear time limits.
- Emails, and SMS once a provider is set up, go out in English and Urdu.
- Invoices are PDFs, reusing the M8 Urdu-capable PDF code.
- Analytics switch to real `CHECKOUT` orders automatically, and demo data stays separate, as already designed.

### Ledger, commission and payouts (M20)

- An append-only ledger per store: sale, commission, refund and payout entries.
- The commission rate is snapshotted on each sub-order, as M8 designed.
- Payouts are batched after delivery plus the return window, with an admin payout screen, statements for sellers and an audit entry for every payout.

### Reviews and ratings (M21)

Only verified buyers can review, after delivery. Reviews are moderated with the existing report tools, and the rating joins the public trust score as a new criterion. Sellers can reply once.

## 6. Data model additions

| Area            | Tables                                                                                                                                         | Notes                                                                |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Style profiles  | `product_style_profiles`, `product_style_colours`                                                                                              | Per product; `source` is AI or SELLER per field; indexed for filters |
| Outfit matching | `outfit_analyses`, `outfit_matches`, `saved_looks`                                                                                             | Photo kept 24 hours; analysis and confirmed profile kept as JSON     |
| Try-on          | `try_on_assets`                                                                                                                                | Transparent cut-out per piece, and its real width and height in mm   |
| Customers       | `customer_addresses`, `wishlist_items`, `carts`, `cart_items`                                                                                  | Owned by the user; no store scope                                    |
| Commerce        | existing `orders`, `store_orders`, `payments`, `refunds`, `store_ledger_entries`, `payouts`, plus `stock_reservations`, `shipments`, `returns` | Store-scoped tables use row-level security as in Phase 1             |
| Reviews         | `product_reviews`, `review_replies`                                                                                                            | One review per delivered item                                        |

Every new store-scoped table gets row-level security, and the M11 security test fails if one doesn't.

## 7. Proposed extras (not included unless you approve)

| #   | Proposal                                                             | Why                                                     | Size |
| --- | -------------------------------------------------------------------- | ------------------------------------------------------- | ---- |
| Q1  | Two-person approval for high-risk store approvals and large payouts  | Reduces insider fraud now that money moves (Phase 1 P3) | S    |
| Q2  | Passkeys for staff and customers                                     | Phishing-resistant sign-in (Phase 1 P4)                 | S    |
| Q3  | Error tracking and tracing                                           | Faster debugging of payments in production (Phase 1 P6) | S    |
| Q4  | Masha and ratti shown beside tola                                    | Familiar to traditional buyers (Phase 1 P7)             | S    |
| Q5  | "Complete the look" on product pages, using the same matching engine | More sales from each visit, almost free once M14 exists | S    |

## 8. Milestones

The AI work comes before payments. It doesn't depend on the payment partner or legal advice, which take time to arrange, and it works with enquiries before checkout exists.

| #       | Milestone                    | Delivers                                                                                                                    | Exit proof                                                                                          |
| ------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **M12** | Light local setup            | Native services, `local:up`, tests against local services, docs                                                             | Everything healthy and tested with Docker Desktop quit; memory measured                             |
| **M13** | Customer accounts            | Customer sign-up, addresses, wishlist, saved looks shell, data export and deletion                                          | E2E for a customer; a customer can't reach any seller data                                          |
| **M14** | Style profiles               | Profile schema, AI drafting from details and photos, measured colours, seller review                                        | Seeded products profiled; seller corrections kept; evaluation set for profiles                      |
| **M15** | Outfit matching and try-on   | Photo and description analysis, editable profile, matching engine, looks, browser try-on, styled board, seller cut-out tool | Outfit evaluation meets the thresholds; never a product that isn't in stock; photos deleted on time |
| **M16** | Storefront and search        | Home and category pages, search with style and colour filters                                                               | Search relevance fixtures; load smoke test on search                                                |
| **M17** | Cart and checkout            | Multi-store cart, stock reservation, price lock                                                                             | No overselling under concurrent checkouts; price-change acceptance tested                           |
| **M18** | Payments and refunds         | Provider port, mock and sandbox adapter, webhooks, reconciliation, due-diligence checks                                     | Sandbox payments end to end; repeated webhooks change nothing                                       |
| **M19** | Orders, shipping and returns | Seller order handling, tracking, returns, notifications, invoices                                                           | E2E from order to delivery to return, in EN and UR                                                  |
| **M20** | Ledger and payouts           | Store ledger, commission, payout batches, statements                                                                        | Ledger balances to the paisa against hand-checked fixtures                                          |
| **M21** | Reviews and ratings          | Verified-buyer reviews, moderation, trust score criterion                                                                   | Only buyers can review; reports reach moderation                                                    |
| **M22** | Hardening and release        | Security review including payments, load test, restore drill, runbook updates                                               | As M11, plus a payment-failure drill                                                                |

M15, M17 and M18 are the largest.

## 9. Risks and items for specialists

| Risk                                  | Why it matters                                                          | Mitigation                                                            |
| ------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------- |
| **Payment partner and licensing**     | Holding and paying out customers' money likely needs a licensed partner | You choose a partner and get legal advice before M18                  |
| **DPMS and AML duties**               | Large jewellery sales bring customer checks and records                 | Counsel confirms the rules; M18 builds what they specify              |
| **Matching quality**                  | Bad suggestions lose trust quickly                                      | Measured colours, customer confirmation, evaluation thresholds        |
| **Outfit photos are personal**        | They may show faces, homes or children                                  | 24-hour deletion, no inferences about people, crop prompt             |
| **Try-on accuracy**                   | A preview can't match real life exactly                                 | True-size placement, a clear "approximate" label, no generated images |
| **Memurai licence and compatibility** | Not on BullMQ's tested list                                             | Tested first in M12, with a WSL Valkey fallback                       |
| **Phones in Pakistan**                | Try-on models need a reasonably modern phone                            | Styled board and photo mode for phones that can't run live camera     |

## 10. What I need from you

**Decisions**

1. Approve this plan, or tell me what to change.
2. Approve or decline **Q1–Q5**. I recommend Q3 and Q5.
3. The try-on approach: **the browser preview (recommended)**, or should AI-generated photos be explored later?
4. **Outfit photos:** about 100 real outfit photos you are allowed to use, for the evaluation set, ideally before M15.
5. Before M18: the **payment partner**, **commission rate**, **payout timing** and **cash on delivery (yes or no)**, and the legal advice on DPMS and AML.

**Before M12, on this machine:** nothing. The setup script downloads everything. You can quit Docker Desktop once M12 is merged; CI keeps using Docker on GitHub's machines.

**For live AI:** an Anthropic API key when you want real analysis. Until then everything runs on the mock, and that is reported as "verified with mock".

## Sources

- [BullMQ: Redis compatibility](https://docs.bullmq.io/guide/redis-tm-compatibility/) and [a report of Garnet failing with BullMQ](https://github.com/taskforcesh/bullmq/discussions/2484)
- [Running Redis natively on Windows with Memurai](https://redis.io/learn/howtos/how-to-run-redis-on-windows-natively-with-memurai/)
- [PostgreSQL Windows downloads, including the zip of binaries](https://postgresql.org/download/windows/) and [a portable PostgreSQL 18 guide](https://notepad.onghu.com/2025/portable-postgresql-on-windows-without-installation-pg18/)
- [SeaweedFS getting started](https://github.com/chrislusf/seaweedfs/wiki/Getting-Started)
- [Face tracking in the browser with MediaPipe](https://medium.com/@kenzic/real-time-face-tracking-in-the-browser-with-mediapipe-7c818c96b4ca)
- [GlamTry: virtual try-on for accessories](https://arxiv.org/html/2409.14553v1) (on the limits of generated try-on)
