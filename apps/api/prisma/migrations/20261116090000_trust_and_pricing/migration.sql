-- CreateEnum
CREATE TYPE "RateUnit" AS ENUM ('GRAM', 'TOLA');

-- CreateEnum
CREATE TYPE "RateSource" AS ENUM ('MANUAL', 'API');

-- CreateEnum
CREATE TYPE "QuoteStatus" AS ENUM ('APPLIED', 'FROZEN', 'NO_RATE', 'MISSING_DETAILS');

-- CreateEnum
CREATE TYPE "VerificationKind" AS ENUM ('CERTIFICATE', 'HALLMARK');

-- CreateEnum
CREATE TYPE "VerificationLevel" AS ENUM ('SELLER_DECLARED', 'DOCUMENT_REVIEWED', 'ISSUER_CONFIRMED');

-- AlterEnum
ALTER TYPE "FilePurpose" ADD VALUE 'PRODUCT_VERIFICATION';

-- CreateTable
CREATE TABLE "platform_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "metal_rates" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "metal" "Metal" NOT NULL,
    "per_gram_minor" BIGINT NOT NULL,
    "entered_unit" "RateUnit" NOT NULL,
    "entered_minor" BIGINT NOT NULL,
    "tola_mg" INTEGER NOT NULL,
    "source" "RateSource" NOT NULL DEFAULT 'MANUAL',
    "entered_by" UUID,
    "effective_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "metal_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_rules" (
    "variant_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "making_charge_minor" BIGINT NOT NULL DEFAULT 0,
    "making_per_gram_minor" BIGINT NOT NULL DEFAULT 0,
    "gemstone_value_minor" BIGINT NOT NULL DEFAULT 0,
    "markup_bps" INTEGER NOT NULL DEFAULT 0,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_rules_pkey" PRIMARY KEY ("variant_id")
);

-- CreateTable
CREATE TABLE "price_calculations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "rate_id" UUID,
    "status" "QuoteStatus" NOT NULL,
    "inputs" JSONB NOT NULL,
    "total_minor" BIGINT,
    "previous_price_minor" BIGINT NOT NULL,
    "price_minor" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_calculations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_stale_alerts" (
    "store_id" UUID NOT NULL,
    "rate_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rate_stale_alerts_pkey" PRIMARY KEY ("store_id","rate_id")
);

-- CreateTable
CREATE TABLE "store_policies" (
    "store_id" UUID NOT NULL,
    "returns_en" TEXT NOT NULL,
    "returns_ur" TEXT,
    "delivery_en" TEXT NOT NULL,
    "delivery_ur" TEXT,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_policies_pkey" PRIMARY KEY ("store_id")
);

-- CreateTable
CREATE TABLE "product_verifications" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "kind" "VerificationKind" NOT NULL,
    "issuer" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "issued_on" DATE,
    "file_id" UUID,
    "level" "VerificationLevel" NOT NULL DEFAULT 'SELLER_DECLARED',
    "rejected_note" TEXT,
    "review_note" TEXT,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trust_snapshots" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "score" INTEGER NOT NULL,
    "criteria" JSONB NOT NULL,
    "rule_version" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trust_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "metal_rates_metal_effective_at_idx" ON "metal_rates"("metal", "effective_at");

-- CreateIndex
CREATE INDEX "pricing_rules_store_id_idx" ON "pricing_rules"("store_id");

-- CreateIndex
CREATE INDEX "price_calculations_variant_id_created_at_idx" ON "price_calculations"("variant_id", "created_at");

-- CreateIndex
CREATE INDEX "price_calculations_store_id_created_at_idx" ON "price_calculations"("store_id", "created_at");

-- CreateIndex
CREATE INDEX "product_verifications_store_id_product_id_idx" ON "product_verifications"("store_id", "product_id");

-- CreateIndex
CREATE INDEX "product_verifications_level_created_at_idx" ON "product_verifications"("level", "created_at");

-- CreateIndex
CREATE INDEX "trust_snapshots_store_id_created_at_idx" ON "trust_snapshots"("store_id", "created_at");

-- AddForeignKey
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_calculations" ADD CONSTRAINT "price_calculations_rate_id_fkey" FOREIGN KEY ("rate_id") REFERENCES "metal_rates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_policies" ADD CONSTRAINT "store_policies_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_verifications" ADD CONSTRAINT "product_verifications_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trust_snapshots" ADD CONSTRAINT "trust_snapshots_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---- Keys that tie rows to their own store ----------------------------------------------------------

ALTER TABLE "stored_files" ADD CONSTRAINT stored_files_id_store_id_key UNIQUE (id, store_id);

ALTER TABLE "pricing_rules" ADD CONSTRAINT pricing_rules_variant_fkey
  FOREIGN KEY (variant_id, store_id) REFERENCES "product_variants"(id, store_id) ON DELETE CASCADE;
ALTER TABLE "price_calculations" ADD CONSTRAINT price_calculations_variant_fkey
  FOREIGN KEY (variant_id, store_id) REFERENCES "product_variants"(id, store_id) ON DELETE CASCADE;
ALTER TABLE "product_verifications" ADD CONSTRAINT product_verifications_product_fkey
  FOREIGN KEY (product_id, store_id) REFERENCES "products"(id, store_id) ON DELETE CASCADE;
ALTER TABLE "product_verifications" ADD CONSTRAINT product_verifications_file_fkey
  FOREIGN KEY (file_id, store_id) REFERENCES "stored_files"(id, store_id) ON DELETE RESTRICT;
ALTER TABLE "rate_stale_alerts" ADD CONSTRAINT rate_stale_alerts_store_fkey
  FOREIGN KEY (store_id) REFERENCES "stores"(id) ON DELETE CASCADE;
ALTER TABLE "rate_stale_alerts" ADD CONSTRAINT rate_stale_alerts_rate_fkey
  FOREIGN KEY (rate_id) REFERENCES "metal_rates"(id) ON DELETE CASCADE;

-- ---- Integrity -----------------------------------------------------------------------------------

ALTER TABLE "metal_rates" ADD CONSTRAINT metal_rates_amounts_check CHECK (
  per_gram_minor > 0 AND entered_minor > 0 AND tola_mg BETWEEN 11000 AND 12000
);
ALTER TABLE "pricing_rules" ADD CONSTRAINT pricing_rules_amounts_check CHECK (
  making_charge_minor >= 0 AND making_per_gram_minor >= 0 AND gemstone_value_minor >= 0
  AND markup_bps BETWEEN 0 AND 10000
);
-- An applied calculation sets the price to its total; any other leaves the price as it was.
ALTER TABLE "price_calculations" ADD CONSTRAINT price_calculations_result_check CHECK (
  (status = 'APPLIED' AND total_minor IS NOT NULL AND price_minor = total_minor)
  OR (status <> 'APPLIED' AND price_minor = previous_price_minor)
);
ALTER TABLE "product_verifications" ADD CONSTRAINT product_verifications_review_check CHECK (
  (level = 'SELLER_DECLARED') OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
);
-- Only a record with a document can be marked as reviewed from that document.
ALTER TABLE "product_verifications" ADD CONSTRAINT product_verifications_document_check CHECK (
  level <> 'DOCUMENT_REVIEWED' OR file_id IS NOT NULL
);
ALTER TABLE "trust_snapshots" ADD CONSTRAINT trust_snapshots_score_check CHECK (score BETWEEN 0 AND 100);

-- ---- Default settings ------------------------------------------------------------------------------
-- The tola follows the market and defaults to 11.664 g (plan section 0).

INSERT INTO "platform_settings" (key, value) VALUES
  ('tolaMg', '11664'),
  ('rateMaxAgeHours', '24');

-- ---- Row-level security --------------------------------------------------------------------------

-- Settings and rates are the same for everyone: anyone may read them, only staff may write.
ALTER TABLE "platform_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_settings_select ON "platform_settings" FOR SELECT USING (true);
CREATE POLICY platform_settings_update ON "platform_settings" FOR UPDATE
  USING (app_platform_access()) WITH CHECK (app_platform_access());
REVOKE INSERT, DELETE, TRUNCATE ON "platform_settings" FROM zewar_app;

-- Rates are a history: a correction is a new rate, never an edit.
ALTER TABLE "metal_rates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY metal_rates_select ON "metal_rates" FOR SELECT USING (true);
CREATE POLICY metal_rates_insert ON "metal_rates" FOR INSERT WITH CHECK (app_platform_access());
REVOKE UPDATE, DELETE, TRUNCATE ON "metal_rates" FROM zewar_app;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pricing_rules', 'store_policies', 'rate_stale_alerts'] LOOP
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

-- Calculations explain prices, so they are only ever added.
ALTER TABLE "price_calculations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY price_calculations_select ON "price_calculations" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY price_calculations_insert ON "price_calculations" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
REVOKE UPDATE, DELETE, TRUNCATE ON "price_calculations" FROM zewar_app;

-- Sellers add and remove their records; staff review them on the audited path.
ALTER TABLE "product_verifications" ENABLE ROW LEVEL SECURITY;
CREATE POLICY product_verifications_select ON "product_verifications" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY product_verifications_insert ON "product_verifications" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
CREATE POLICY product_verifications_update ON "product_verifications" FOR UPDATE
  USING (app_platform_access()) WITH CHECK (app_platform_access());
CREATE POLICY product_verifications_delete ON "product_verifications" FOR DELETE
  USING (store_id = app_current_store_id());
REVOKE TRUNCATE ON "product_verifications" FROM zewar_app;

-- A reviewed record cannot be quietly edited back to something else by the store.
CREATE FUNCTION app_check_verification_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.store_id <> OLD.store_id OR NEW.product_id <> OLD.product_id OR NEW.kind <> OLD.kind
     OR NEW.issuer <> OLD.issuer OR NEW.number <> OLD.number
     OR NEW.file_id IS DISTINCT FROM OLD.file_id THEN
    RAISE EXCEPTION 'a review cannot change what was declared' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER product_verifications_review_check
  BEFORE UPDATE ON "product_verifications"
  FOR EACH ROW EXECUTE FUNCTION app_check_verification_review();

-- Snapshots are written by the hourly job on the platform path, and read by the store and staff.
ALTER TABLE "trust_snapshots" ENABLE ROW LEVEL SECURITY;
CREATE POLICY trust_snapshots_select ON "trust_snapshots" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY trust_snapshots_insert ON "trust_snapshots" FOR INSERT
  WITH CHECK (store_id = app_current_store_id() OR app_platform_access());
REVOKE UPDATE, DELETE, TRUNCATE ON "trust_snapshots" FROM zewar_app;
