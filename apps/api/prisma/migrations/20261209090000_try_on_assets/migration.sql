-- Try-on images (M15b): one clean cut-out per piece, with its real size, for the browser preview.

-- CreateEnum
CREATE TYPE "TryOnKind" AS ENUM ('EARRING', 'NECKLACE', 'TIKKA');

-- CreateEnum
CREATE TYPE "TryOnStatus" AS ENUM ('AWAITING_UPLOAD', 'PROCESSING', 'READY', 'REJECTED', 'FAILED');

-- CreateTable
CREATE TABLE "try_on_assets" (
    "product_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "kind" "TryOnKind" NOT NULL,
    "status" "TryOnStatus" NOT NULL DEFAULT 'AWAITING_UPLOAD',
    "reject_reason" TEXT,
    "long_side_mm" INTEGER NOT NULL,
    "width_mm" INTEGER,
    "height_mm" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "size_bytes" INTEGER NOT NULL,
    "storage_key" TEXT,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(6),

    CONSTRAINT "try_on_assets_pkey" PRIMARY KEY ("product_id")
);

-- CreateIndex
CREATE INDEX "try_on_assets_store_id_idx" ON "try_on_assets"("store_id");

-- CreateIndex
CREATE UNIQUE INDEX "try_on_assets_product_id_store_id_key" ON "try_on_assets"("product_id", "store_id");

-- AddForeignKey
ALTER TABLE "try_on_assets" ADD CONSTRAINT "try_on_assets_product_id_store_id_fkey" FOREIGN KEY ("product_id", "store_id") REFERENCES "products"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Real jewellery is between a few millimetres and a long rani haar.
ALTER TABLE "try_on_assets" ADD CONSTRAINT try_on_assets_size_check
  CHECK (long_side_mm BETWEEN 3 AND 600
    AND (width_mm IS NULL OR width_mm BETWEEN 1 AND 600)
    AND (height_mm IS NULL OR height_mm BETWEEN 1 AND 600));
-- Only a checked, re-encoded image is ever shown.
ALTER TABLE "try_on_assets" ADD CONSTRAINT try_on_assets_ready_check
  CHECK (status <> 'READY'
    OR (storage_key IS NOT NULL AND width_mm IS NOT NULL AND height_mm IS NOT NULL
      AND width IS NOT NULL AND height IS NOT NULL));

-- A store sees and changes only its own try-on images, like the rest of the catalogue.
ALTER TABLE "try_on_assets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY try_on_assets_select ON "try_on_assets" FOR SELECT
  USING (store_id = app_current_store_id());
CREATE POLICY try_on_assets_insert ON "try_on_assets" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
CREATE POLICY try_on_assets_update ON "try_on_assets" FOR UPDATE
  USING (store_id = app_current_store_id()) WITH CHECK (store_id = app_current_store_id());
CREATE POLICY try_on_assets_delete ON "try_on_assets" FOR DELETE
  USING (store_id = app_current_store_id());
REVOKE TRUNCATE ON "try_on_assets" FROM zewar_app;
