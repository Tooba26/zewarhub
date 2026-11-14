# ADR 0010: Orders, analytics and exports (M8)

**Status:** Proposed with M8, 2026-11-14

## Context

The plan (sections 4, 8 and 12) asks for the order model, a seed generator for the empty-data problem, metrics defined once and checked against hand-calculated figures, charts with date filters, and CSV and PDF exports in English and Urdu that run in the background and expire. The owner also asked for methods that stay light on memory and scale, because the development machine has about 8 GB of RAM.

## Decisions

1. **Orders follow the plan's commerce tables.** `customers`, `orders` and `payments` are platform-level, because one order can cover several stores; no store can read them, not even its own customers' names. Each store's share is a `store_orders` row with `store_order_items` (title, SKU and price copied at sale) and `refunds`. Commission is copied onto the sub-order. `store_ledger_entries` and `payouts` wait for checkout, which is not in Phase 1.
2. **Every sales and demand row has a `data_source`: `SEED` or `CHECKOUT`.** A report reads one source, never both: real sales whenever a store has any, demo rows only for a store with none, and never demo rows in production. The page, the PDF and the export list say "Demo data" when that is what is shown.
3. **Stores cannot write sales.** Row-level security lets a store read its own sub-orders, items, refunds, demand events and totals. Writing any of them, and anything on customers, orders and payments, needs the audited platform path (checkout, public pages and the seed). A trigger refuses refunds on unpaid orders, refunds with another data source, refunds before payment, and refunds that add up to more than was paid.
4. **Reports read daily rollups, not orders.** `store_daily_metrics` and `product_daily_metrics` hold one row per store, source and local day (and product). They are rebuilt in SQL (`DELETE` then `INSERT … SELECT … GROUP BY`) for a range of days, under an advisory lock. A dashboard costs one row per day however many orders a store has, and the work of a rebuild is proportional to the rows in its range, not to the store's history. Checkout can later rebuild just the days it touched. Covering indexes serve the rebuild and the distinct-customer count without reading the tables.
5. **Metric definitions live in one place** (`report-data.ts` and `rollups.ts`), used by the dashboard, the CSV files and the PDF, so they always agree:
   - Revenue: paid item totals minus refunds, before commission. A refund counts on the day it is made, so past days never change after a report is sent.
   - Orders: sub-orders paid in the range, including those refunded later. Unpaid and cancelled ones are not sales; a check constraint ties "has a payment time" to the status.
   - Average order: revenue divided by orders, rounded to the paisa.
   - New customer: first paid sub-order at this store falls in the range. Returning: paid here before. Returning is the distinct paying customers in the range minus the new ones, so it is one indexed count, not a scan of history.
   - Best sellers: by quantity and by sales, separately. Sales by product are before refunds, because a refund belongs to a whole sub-order.
   - Most demanded: views × 1 + wishlists × 3 + enquiries × 5. The weights are returned with the figures and shown on the page and in the PDF.
   - Days are the store's own days (`stores.timezone`, `Asia/Karachi` by default): a sale at 23:30 in Karachi belongs to that day, even though it is the previous day in UTC. Ranges compare with the same number of days just before.
6. **Charts are plain HTML and CSS**, columns positioned from one baseline, with no chart library to load. Daily points up to 62 days, weekly up to 186, monthly beyond. One measure per chart (revenue and orders have different scales), one colour (a day below zero is shown by position, since the theme's chart and danger colours are too close in dark mode), a hover or focus tooltip, and a table view for every chart. Time runs left to right in both languages, as in the PDF.
7. **The seed runs entirely inside PostgreSQL.** `generate_series` builds the orders, items, refunds and demand events from the store's own priced products; `setseed` and an explicit row order make every draw repeatable. Running it again replaces the store's demo rows and never touches real ones. It refuses production and stores without priced products. It is a command, `seed:demo`, not an API.
8. **Exports are background jobs on the `reports` queue.** At most three per store can be waiting or running. Order CSVs are read in keyset batches of 500 sub-orders, each in its own short transaction, and streamed to private storage in 5 MB multipart parts, so memory stays flat for any size. CSVs start with a byte-order mark (Excel needs it for Urdu), use plain decimals, show customers only as a short pseudonymous reference, and escape spreadsheet formulas. Download links are short-lived and logged. Files expire after `REPORT_EXPORT_TTL_HOURS` (default 72); downloads refuse them at once, and an hourly job deletes the files.
9. **PDFs are made with pdfkit and Noto Naskh Arabic** (SIL Open Font License, shipped in `apps/api/assets/fonts`). pdfkit shapes Arabic script through fontkit but does not reorder mixed text, so a small implementation of the Unicode bidirectional algorithm (the rules reports need) splits each line into runs and orders them. Urdu words are drawn one by one with explicit gaps, which makes spacing exact in every PDF viewer. Naskh was chosen over Nastaliq, which fontkit does not position reliably. The native Urdu review should include the PDF.

## Consequences

- Rollups must be rebuilt whenever sales or demand rows change. In Phase 1 only the seed writes them, and it rebuilds in the same transaction. Checkout and the public pages (M10) will need to rebuild the days they touch, for example through an outbox event.
- Real sellers see an empty state until checkout or enquiries exist; demo data appears only where someone ran the seed, outside production.
- The API image carries two font files (about 530 KB).
