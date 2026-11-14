-- CreateEnum
CREATE TYPE "FingerprintKind" AS ENUM ('DOCUMENT', 'PRODUCT');

-- CreateEnum
CREATE TYPE "MediaKind" AS ENUM ('IMAGE', 'VIDEO');

-- CreateEnum
CREATE TYPE "MediaStatus" AS ENUM ('AWAITING_UPLOAD', 'PROCESSING', 'READY', 'REJECTED', 'FAILED');

-- CreateEnum
CREATE TYPE "AiDisclosure" AS ENUM ('NOT_AI', 'AI_EDITED', 'AI_GENERATED');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'UPHELD', 'DISMISSED');

-- CreateEnum
CREATE TYPE "CsvImportStatus" AS ENUM ('VALIDATED', 'COMMITTED');

-- CreateEnum
CREATE TYPE "CsvRowStatus" AS ENUM ('VALID', 'INVALID', 'EXISTING', 'CREATED', 'SKIPPED');

-- AlterTable
ALTER TABLE "image_fingerprints" ADD COLUMN     "kind" "FingerprintKind" NOT NULL DEFAULT 'DOCUMENT';

-- CreateTable
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "kind" "MediaKind" NOT NULL,
    "status" "MediaStatus" NOT NULL DEFAULT 'AWAITING_UPLOAD',
    "reject_reason" TEXT,
    "file_name" TEXT NOT NULL,
    "declared_type" TEXT NOT NULL,
    "detected_type" TEXT,
    "size_bytes" INTEGER NOT NULL,
    "sha256" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "duration_ms" INTEGER,
    "position" INTEGER NOT NULL,
    "ai_disclosure" "AiDisclosure" NOT NULL,
    "alt_en" TEXT,
    "alt_ur" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(6),
    "removed_at" TIMESTAMPTZ(6),

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_renditions" (
    "media_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "size_bytes" INTEGER NOT NULL,

    CONSTRAINT "media_renditions_pkey" PRIMARY KEY ("media_id","name")
);

-- CreateTable
CREATE TABLE "media_ai_signals" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "media_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "suggests" "AiDisclosure",
    "detail" TEXT NOT NULL,
    "score" DOUBLE PRECISION,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_ai_signals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_disclosure_disputes" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "media_id" UUID NOT NULL,
    "declared" "AiDisclosure" NOT NULL,
    "suggested" "AiDisclosure" NOT NULL,
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),
    "resolved_by" UUID,
    "note" TEXT,
    "corrected" "AiDisclosure",

    CONSTRAINT "ai_disclosure_disputes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "csv_imports" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "status" "CsvImportStatus" NOT NULL DEFAULT 'VALIDATED',
    "total_rows" INTEGER NOT NULL,
    "created_products" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "committed_at" TIMESTAMPTZ(6),

    CONSTRAINT "csv_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "csv_import_rows" (
    "import_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "product_ref" TEXT NOT NULL,
    "sku" TEXT,
    "status" "CsvRowStatus" NOT NULL,
    "raw" JSONB NOT NULL,
    "parsed" JSONB,
    "errors" JSONB NOT NULL DEFAULT '[]',
    "product_id" UUID,

    CONSTRAINT "csv_import_rows_pkey" PRIMARY KEY ("import_id","row_number")
);

-- CreateIndex
CREATE INDEX "media_assets_product_id_position_idx" ON "media_assets"("product_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_id_store_id_key" ON "media_assets"("id", "store_id");

-- CreateIndex
CREATE INDEX "media_ai_signals_media_id_idx" ON "media_ai_signals"("media_id");

-- CreateIndex
CREATE INDEX "ai_disclosure_disputes_status_opened_at_idx" ON "ai_disclosure_disputes"("status", "opened_at");

-- CreateIndex
CREATE INDEX "ai_disclosure_disputes_media_id_idx" ON "ai_disclosure_disputes"("media_id");

-- CreateIndex
CREATE INDEX "csv_imports_store_id_created_at_idx" ON "csv_imports"("store_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "csv_imports_id_store_id_key" ON "csv_imports"("id", "store_id");

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_product_id_store_id_fkey" FOREIGN KEY ("product_id", "store_id") REFERENCES "products"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_renditions" ADD CONSTRAINT "media_renditions_media_id_store_id_fkey" FOREIGN KEY ("media_id", "store_id") REFERENCES "media_assets"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_ai_signals" ADD CONSTRAINT "media_ai_signals_media_id_store_id_fkey" FOREIGN KEY ("media_id", "store_id") REFERENCES "media_assets"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_disclosure_disputes" ADD CONSTRAINT "ai_disclosure_disputes_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_disclosure_disputes" ADD CONSTRAINT "ai_disclosure_disputes_media_id_store_id_fkey" FOREIGN KEY ("media_id", "store_id") REFERENCES "media_assets"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "csv_imports" ADD CONSTRAINT "csv_imports_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "csv_import_rows" ADD CONSTRAINT "csv_import_rows_import_id_store_id_fkey" FOREIGN KEY ("import_id", "store_id") REFERENCES "csv_imports"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---- Row-level security --------------------------------------------------------------------------
-- A store sees and changes only its own rows; platform staff read through the audited path.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'media_renditions', 'media_ai_signals', 'csv_imports', 'csv_import_rows'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR SELECT USING (store_id = app_current_store_id() OR app_platform_access())',
      t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR INSERT WITH CHECK (store_id = app_current_store_id())',
      t || '_insert', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR UPDATE USING (store_id = app_current_store_id()) WITH CHECK (store_id = app_current_store_id())',
      t || '_update', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR DELETE USING (store_id = app_current_store_id())',
      t || '_delete', t);
    EXECUTE format('REVOKE TRUNCATE ON %I FROM zewar_app', t);
  END LOOP;
END $$;

-- Media: staff may correct a disclosure when they uphold a dispute, and nothing else.
ALTER TABLE "media_assets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY media_assets_select ON "media_assets" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY media_assets_insert ON "media_assets" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
CREATE POLICY media_assets_update ON "media_assets" FOR UPDATE
  USING (store_id = app_current_store_id() OR app_platform_access())
  WITH CHECK (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY media_assets_delete ON "media_assets" FOR DELETE
  USING (store_id = app_current_store_id());
REVOKE TRUNCATE ON "media_assets" FROM zewar_app;

-- Disputes are opened by the media checker for the store and decided by staff. Never deleted.
ALTER TABLE "ai_disclosure_disputes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY ai_disputes_select ON "ai_disclosure_disputes" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY ai_disputes_insert ON "ai_disclosure_disputes" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
CREATE POLICY ai_disputes_update ON "ai_disclosure_disputes" FOR UPDATE
  USING (app_platform_access()) WITH CHECK (app_platform_access());
REVOKE DELETE, TRUNCATE ON "ai_disclosure_disputes" FROM zewar_app;

-- A decided dispute stays decided, and only an upheld one carries a correction.
ALTER TABLE "ai_disclosure_disputes" ADD CONSTRAINT ai_disputes_outcome_check CHECK (
  (status = 'OPEN' AND resolved_at IS NULL AND corrected IS NULL)
  OR (status = 'UPHELD' AND resolved_at IS NOT NULL AND resolved_by IS NOT NULL AND corrected IS NOT NULL)
  OR (status = 'DISMISSED' AND resolved_at IS NOT NULL AND resolved_by IS NOT NULL AND corrected IS NULL)
);
CREATE UNIQUE INDEX ai_disputes_one_open ON "ai_disclosure_disputes" (media_id) WHERE status = 'OPEN';

ALTER TABLE "media_assets" ADD CONSTRAINT media_assets_position_check CHECK (position >= 0);
ALTER TABLE "media_assets" ADD CONSTRAINT media_assets_size_check CHECK (size_bytes > 0);

CREATE FUNCTION app_check_dispute_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'OPEN' THEN
    RAISE EXCEPTION 'a decided dispute cannot change' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.media_id <> OLD.media_id OR NEW.store_id <> OLD.store_id
     OR NEW.declared <> OLD.declared OR NEW.suggested <> OLD.suggested THEN
    RAISE EXCEPTION 'a dispute keeps what it was opened about' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER ai_disputes_change_check
  BEFORE UPDATE ON "ai_disclosure_disputes"
  FOR EACH ROW EXECUTE FUNCTION app_check_dispute_change();
