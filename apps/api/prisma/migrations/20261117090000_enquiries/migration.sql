-- CreateEnum
CREATE TYPE "EnquiryStatus" AS ENUM ('NEW', 'HANDLED');

-- CreateTable
CREATE TABLE "enquiries" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "message" TEXT NOT NULL,
    "status" "EnquiryStatus" NOT NULL DEFAULT 'NEW',
    "source_hash" TEXT NOT NULL,
    "handled_by" UUID,
    "handled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "enquiries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "enquiries_store_id_created_at_idx" ON "enquiries"("store_id", "created_at");

-- AddForeignKey
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- An enquiry is about a product of the same store.
ALTER TABLE "enquiries" ADD CONSTRAINT enquiries_product_fkey
  FOREIGN KEY (product_id, store_id) REFERENCES "products"(id, store_id) ON DELETE CASCADE;
ALTER TABLE "enquiries" ADD CONSTRAINT enquiries_contact_check
  CHECK (email IS NOT NULL OR phone IS NOT NULL);
ALTER TABLE "enquiries" ADD CONSTRAINT enquiries_handled_check
  CHECK ((status = 'HANDLED') = (handled_at IS NOT NULL AND handled_by IS NOT NULL));

-- Written for the store from a public page; read and marked handled by the store. Staff can read
-- them on the audited path when looking into a report.
ALTER TABLE "enquiries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY enquiries_select ON "enquiries" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY enquiries_insert ON "enquiries" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
CREATE POLICY enquiries_update ON "enquiries" FOR UPDATE
  USING (store_id = app_current_store_id()) WITH CHECK (store_id = app_current_store_id());
REVOKE DELETE, TRUNCATE ON "enquiries" FROM zewar_app;
