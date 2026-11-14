# ADR 0013: Public store and product pages, enquiries and real demand (M10b)

**Status:** Proposed with M10b, 2026-11-17

## Context

Proposal P1, approved with the plan, adds read-only public product pages with an enquiry form, so that sellers get real views and enquiries in Phase 1. The trust score, policies and certificate levels from M10a should be visible to customers, and real demand should reach the analytics from M8.

## Decisions

1. **Public reads run in the store's own scope.** Each public request names its store, and every query runs under that store's row-level security, so it can reach no other store's rows. It returns only approved stores, published products, processed media and accepted certificate records (records staff turned down are left out). Internal risk findings, private documents and contact details never appear. Pages stay on `/stores/:storeId` addresses, as in M5; readable slugs can come later without breaking these.
2. **Media is served through short-lived signed links** from the private bucket, as in the dashboard (ADR 0009), signed at the start of a 30-minute window so browsers can cache them. A public bucket and a CDN are a deployment choice for later, not needed to launch.
3. **Each photo and video shows the seller's AI disclosure** ("Edited with AI", "Made with AI"), and the page says when some pictures were made or changed with AI.
4. **Rate-priced variants say so**, with the date of the rate behind the price. Certificates show their level (declared by seller, document reviewed by ZewarHub, confirmed with issuer), and the page repeats that Pakistan has no mandatory hallmarking.
5. **Views are counted in Valkey, not written per request.** A product page view is counted once per visitor per product per day; visitors are recognised by a keyed hash of address and browser, kept for two days, and never stored in the database. Counts collect in one Valkey hash; every five minutes the worker renames it (so new counts start a fresh hash), writes the events in one audited transaction and rebuilds the daily totals for only the store-days it touched. A busy page costs two Valkey commands rather than a database write, and a failed flush is picked up by the next run.
6. **Enquiries** go through the same protections as reports: the shared CAPTCHA (Turnstile in production), five per address per hour, and a strict schema that needs an email address or a phone number. They are written for the store, which reads and marks them handled (`store.update`); nobody can delete them. Owners and managers get an email that names the product only: the customer's message and contact details stay in the dashboard. Each enquiry also counts as demand.
7. **Real demand switches analytics to real data.** Demand events are `CHECKOUT` rows, so a store with real views or enquiries sees its real figures instead of demo data, as the M8 rule says.

## Consequences

- Wishlists need customer accounts, which are not in Phase 1, so the "wishlists" figure stays at zero for real data.
- The CAPTCHA component is shared between the report and enquiry forms.
- Staff can read enquiries only on the audited platform path; there is no staff screen for them yet.
