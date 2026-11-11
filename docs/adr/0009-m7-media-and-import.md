# ADR 0009: Product media, AI disclosure and CSV import (M7)

**Status:** Proposed with M7, 2026-11-11

## Context

The plan (sections 7, 8 and 12) asks for a photo and video pipeline with ordering and compression, an AI disclosure on every piece of media, AI-media signals that never block anything, disputes that people decide, and a CSV import that validates first, reports per row, then commits, idempotently by SKU. Publishing needs at least one processed photo and a disclosure on all media.

## Decisions

1. **Media has its own tables, separate from verification documents.** `media_assets`, `media_renditions`, `media_ai_signals` and `ai_disclosure_disputes`, as the plan lists. A media asset belongs to one product; its child rows are tied to the store by composite keys, and every table has row-level security.
2. **The same safe upload path as documents.** The browser posts straight to a signed quarantine key with size and type enforced by storage. The worker then checks size, malware (ClamAV), and the real type from the file's first bytes. MP4 and QuickTime count as one family, because phones label them loosely.
3. **Only re-encoded files are ever shown.** Photos become WebP at 400, 1000 and 2000 pixels (never enlarged), from the first frame and with orientation applied. Decoding and re-encoding drop EXIF, GPS, XMP, Content Credentials and anything hidden after the image data. Videos are converted with ffmpeg to H.264 MP4 of at most 720p, with metadata and chapters dropped and a WebP poster frame. ffmpeg is always called with argument arrays, never a shell.
4. **Limits:** photos JPEG, PNG or WebP up to 15 MB and 40 megapixels, at least 300 pixels on the short side; videos MP4, MOV or WebM up to 50 MB and 60 seconds; up to 12 pieces of media per product, of which at most 2 videos.
5. **Media is served through short-lived signed links from the private bucket**, signed at the start of a 30-minute window so the same link repeats and browsers can cache it. The web app's Content Security Policy allows images and media from the storage origin only. The public bucket and a CDN arrive with public product pages in M10.
6. **The AI disclosure is required on every upload, with no default.** The column is `NOT NULL` with no default and the API refuses an upload without one. The editor asks the question before files can be chosen, with nothing pre-selected. The seller can change it later; each change is audited.
7. **AI signals are read from the original before re-encoding**, from metadata only (never from pixel data, where tool names could appear by chance):
   - Content Credentials (C2PA) are detected in JPEG, PNG and WebP and read for the IPTC digital source type. Their signatures are **not verified**, and the screens say so.
   - IPTC/XMP `DigitalSourceType` (`trainedAlgorithmicMedia` suggests AI-generated, `compositeWithTrainedAlgorithmicMedia` AI-edited).
   - Known AI tools named in EXIF, XMP or video tags.
   - An optional detection service behind a port (`AI_MEDIA_DETECTOR`), with a mock for tests that production refuses. No provider is wired yet; the plan names Hive or Sightengine.
8. **A mismatch warns and opens a dispute; nothing is blocked or penalised automatically.** When signals suggest more AI than declared, the seller sees a warning and a dispute opens for staff. Saying more than the signals suggest is never flagged. Publish checks never look at signals.
9. **Staff decide disputes with a reason.** Upholding sets the disclosure to the value staff chose; dismissing keeps the seller's. A trigger makes a decided dispute final, a check constraint ties the outcome to its fields, and only one dispute per media can be open. Disputes are never deleted by the application.
10. **Removing media keeps the record** (marked removed, files deleted) so disputes and the audit trail stay meaningful. A published product cannot lose its last photo.
11. **Product photos are fingerprinted** with the same perceptual hash as identity documents, under their own kind. Screening compares product photos only with product photos and adds `IMAGES_MATCH_OTHER_STORE` (+20), weaker than a shared identity because wholesalers share pictures, and never a link to a closed store. The risk rule version is now 2.
12. **CSV import validates everything first and saves on confirmation.** The file is sent as `text/csv` (up to 1 MB and 500 rows) and parsed by a small RFC 4180 reader in `@zewarhub/contracts`, shared with the browser for the template. Rows sharing a `product_ref` become one product; a product is created whole or not at all. Rows are stored with their status and errors, so the report and the downloadable error file come from the same data.
13. **Saving is idempotent by SKU and resumable.** Rows whose SKUs are all in the catalog are reported as already added and skipped. Each product is created in its own transaction that also marks its rows, under a lock on the import, so an interrupted save can be run again and carries on. Opening stock goes through the ledger as a `RECEIVED` movement; an opening balance is not a dip and sends no low-stock email. Imported products are drafts: photos and publishing happen in the editor, as the plan says.
14. **Downloaded CSV cells cannot run as formulas.** Cells starting with `=`, `+`, `-`, `@`, tab or carriage return get a leading apostrophe.

## Consequences

- Publishing now needs a processed photo; M6 integration tests attach one directly in the database.
- The API image includes ffmpeg (about 100 MB larger). CI installs ffmpeg so the video tests run there, and fail rather than skip.
- Product-photo matches count when screening runs (on submission, or when staff run it again). Re-screening other stores when a match appears is still pending, as in M5.
- Signals are only as good as the metadata: stripping it defeats them, and adding it falsely produces a dispute staff can dismiss.
