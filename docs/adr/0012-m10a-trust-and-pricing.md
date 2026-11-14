# ADR 0012: Settings, metal rates, formula pricing, certificates and the trust score (M10a)

**Status:** Proposed with M10a, 2026-11-16

## Context

Plan sections 0, 7 and 12 ask for the tola as a market setting, metal rates entered by staff, optional rate-based prices that freeze on stale rates and keep every calculation, certificates and hallmarks that say who verified them, and a public trust score that counts only what was checked. M10 is split in two: this part has no public pages; M10b adds them.

## Decisions

1. **Settings live in a table.** `platform_settings` holds the tola (11,664 mg by default) and how many hours a rate stays current (24). Anyone may read them; only admins change them, on the audited path. Weights stay stored in milligrams, so changing the tola never alters data.
2. **Rates are a history.** `metal_rates` stores pure-metal prices per gram in paisa, with the unit and amount as entered and the tola in force. The newest rate per metal is current. The application can add rates but never edit or delete one, so a correction is a new rate. Only admins enter rates (reviewers can read them). An API provider can be added later behind the same table (`source`).
3. **The formula is exact integer arithmetic.** `price = net weight × fineness/1000 × rate + making (fixed and per gram) + stone value + markup`. Weights are milligrams and rates paisa per gram, so each term is computed with `BigInt` and rounded once, half up (`formulaPrice` in `@zewarhub/contracts`, unit-tested against hand calculations).
4. **Rules are per variant, for fine jewellery only.** A `pricing_rules` row turns it on. While it is on, the server owns the price: a product save keeps the computed price whatever the editor sent, and a change of weight, metal or purity recalculates it in the same transaction.
5. **Every outcome is stored.** `price_calculations` keeps the inputs, the result and the rate behind each change of outcome (applied, frozen, no rate, missing details), with a check that an applied calculation sets the price and any other leaves it. It is append-only. Calculations are recorded when the outcome changes, not on every read, so the table grows with real events.
6. **Stale rates freeze prices.** When the current rate for a metal is older than the allowed age, prices are recorded as frozen and left as they were. An hourly job finds such stores, and each store's owners and managers get one email per stale rate (`rate_stale_alerts`). A new rate reprices every store that follows that metal, one store at a time in its own scope.
7. **Certificates and hallmarks share one table**, `product_verifications`, with a `kind`; the plan's two tables would have had identical columns. Each record has a level: declared by the seller, document reviewed by ZewarHub, or confirmed with the issuer. Documents use the same quarantine, ClamAV and type checks as verification documents (new purpose `PRODUCT_VERIFICATION`). Only staff change a level, on the audited path; reviewing from a document needs a document, and confirming with the issuer or turning a record down needs a note. A trigger stops a review from changing what was declared. The seller's free-text hallmark field from M6 stays as a seller statement.
8. **The trust score** counts eight criteria with fixed points (approved 20, documents reviewed 15, email 5, phone 10, website ownership 10, policies 15, AI disclosures 15, time on platform 10). A criterion that does not apply (no website, no media) leaves both sides of the fraction, and a store that is not approved scores 0. "Documents reviewed" is met by approval: staff review the identity and business documents as part of every approval, and there is no separate per-document record. Time counts half from 90 days and in full from 180. Internal risk findings are never part of it. Snapshots are kept only when the result changes, compared field by field (PostgreSQL reorders JSON keys), and an hourly job refreshes approved stores in batches.
9. **Policies** (returns and delivery, English with optional Urdu) are a new `store_policies` table and count as published once each has at least 40 characters.

## Consequences

- Public pages (M10b) will read the latest trust snapshot, published policies and verification levels.
- A real rates feed is not wired; staff enter rates by hand, as the plan's development default.
- The product editor still lets the seller type a price for a rule-priced variant, but the server ignores it; the pricing panel shows the price actually in force.
