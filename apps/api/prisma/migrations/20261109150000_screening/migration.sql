-- CreateEnum
CREATE TYPE "RiskBand" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "ReportCategory" AS ENUM ('COUNTERFEIT', 'MISLEADING_PURITY', 'NOT_DELIVERED', 'IMPERSONATION', 'PROHIBITED_ITEMS', 'OTHER');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('OPEN', 'ACTIONED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "AppealStatus" AS ENUM ('OPEN', 'GRANTED', 'DENIED');

-- CreateTable
CREATE TABLE "risk_assessments" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "rule_version" INTEGER NOT NULL,
    "score" INTEGER NOT NULL,
    "band" "RiskBand" NOT NULL,
    "trigger" TEXT NOT NULL,
    "matches" JSONB NOT NULL,
    "website" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "risk_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_reasons" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "assessment_id" UUID NOT NULL,
    "rule_id" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "evidence" JSONB NOT NULL,

    CONSTRAINT "risk_reasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "domain_verifications" (
    "store_id" UUID NOT NULL,
    "domain" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "method" TEXT,
    "verified_at" TIMESTAMPTZ(6),
    "last_checked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "domain_verifications_pkey" PRIMARY KEY ("store_id")
);

-- CreateTable
CREATE TABLE "image_fingerprints" (
    "file_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "dhash" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "image_fingerprints_pkey" PRIMARY KEY ("file_id")
);

-- CreateTable
CREATE TABLE "store_reports" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "category" "ReportCategory" NOT NULL,
    "details" TEXT NOT NULL,
    "reporter_email" TEXT,
    "source_hash" TEXT NOT NULL,
    "status" "ReportStatus" NOT NULL DEFAULT 'OPEN',
    "resolution_note" TEXT,
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suspensions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "report_id" UUID,
    "suspended_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lifted_at" TIMESTAMPTZ(6),
    "lifted_by" UUID,

    CONSTRAINT "suspensions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_appeals" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "status_event_id" UUID NOT NULL,
    "against" "StoreStatus" NOT NULL,
    "message" TEXT NOT NULL,
    "status" "AppealStatus" NOT NULL DEFAULT 'OPEN',
    "response" TEXT,
    "created_by" UUID NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_appeals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "risk_assessments_store_id_version_key" ON "risk_assessments"("store_id", "version");

-- CreateIndex
CREATE INDEX "risk_reasons_assessment_id_idx" ON "risk_reasons"("assessment_id");

-- CreateIndex
CREATE INDEX "image_fingerprints_store_id_idx" ON "image_fingerprints"("store_id");

-- CreateIndex
CREATE INDEX "store_reports_status_created_at_idx" ON "store_reports"("status", "created_at");

-- CreateIndex
CREATE INDEX "store_reports_store_id_created_at_idx" ON "store_reports"("store_id", "created_at");

-- CreateIndex
CREATE INDEX "suspensions_store_id_created_at_idx" ON "suspensions"("store_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "store_appeals_status_event_id_key" ON "store_appeals"("status_event_id");

-- CreateIndex
CREATE INDEX "store_appeals_status_created_at_idx" ON "store_appeals"("status", "created_at");

-- CreateIndex
CREATE INDEX "store_appeals_store_id_created_at_idx" ON "store_appeals"("store_id", "created_at");

-- AddForeignKey
ALTER TABLE "risk_assessments" ADD CONSTRAINT "risk_assessments_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_reasons" ADD CONSTRAINT "risk_reasons_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "risk_assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "domain_verifications" ADD CONSTRAINT "domain_verifications_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "image_fingerprints" ADD CONSTRAINT "image_fingerprints_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_reports" ADD CONSTRAINT "store_reports_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suspensions" ADD CONSTRAINT "suspensions_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_appeals" ADD CONSTRAINT "store_appeals_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---- Row-level security ------------------------------------------------------------------------
-- Screening findings, fingerprints, reports and suspensions are for staff only: sellers never see
-- them, and no store can see another's. Background screening reads across stores through the
-- audited platform path.

ALTER TABLE "risk_assessments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY risk_select ON "risk_assessments" FOR SELECT USING (app_platform_access());
CREATE POLICY risk_insert ON "risk_assessments" FOR INSERT WITH CHECK (app_platform_access());
ALTER TABLE "risk_reasons" ENABLE ROW LEVEL SECURITY;
CREATE POLICY reasons_select ON "risk_reasons" FOR SELECT USING (app_platform_access());
CREATE POLICY reasons_insert ON "risk_reasons" FOR INSERT WITH CHECK (app_platform_access());
-- Assessments are versioned and append-only.
REVOKE UPDATE, DELETE, TRUNCATE ON "risk_assessments", "risk_reasons" FROM zewar_app;

ALTER TABLE "domain_verifications" ENABLE ROW LEVEL SECURITY;
CREATE POLICY domains_select ON "domain_verifications" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY domains_insert ON "domain_verifications" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
CREATE POLICY domains_update ON "domain_verifications" FOR UPDATE
  USING (store_id = app_current_store_id()) WITH CHECK (store_id = app_current_store_id());
CREATE POLICY domains_delete ON "domain_verifications" FOR DELETE
  USING (store_id = app_current_store_id());

-- Written by the file checker for the store; read only across stores, by screening.
ALTER TABLE "image_fingerprints" ENABLE ROW LEVEL SECURITY;
CREATE POLICY fingerprints_select ON "image_fingerprints" FOR SELECT USING (app_platform_access());
CREATE POLICY fingerprints_insert ON "image_fingerprints" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());

-- Anyone may report a public store; the intake runs scoped to that store. Only staff read reports.
ALTER TABLE "store_reports" ENABLE ROW LEVEL SECURITY;
CREATE POLICY reports_select ON "store_reports" FOR SELECT USING (app_platform_access());
CREATE POLICY reports_insert ON "store_reports" FOR INSERT
  WITH CHECK (store_id = app_current_store_id() AND status = 'OPEN');
CREATE POLICY reports_update ON "store_reports" FOR UPDATE
  USING (app_platform_access()) WITH CHECK (app_platform_access());
REVOKE DELETE, TRUNCATE ON "store_reports" FROM zewar_app;

ALTER TABLE "suspensions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY suspensions_all ON "suspensions" FOR ALL
  USING (app_platform_access()) WITH CHECK (app_platform_access());
REVOKE DELETE, TRUNCATE ON "suspensions" FROM zewar_app;

ALTER TABLE "store_appeals" ENABLE ROW LEVEL SECURITY;
CREATE POLICY appeals_select ON "store_appeals" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY appeals_insert ON "store_appeals" FOR INSERT
  WITH CHECK (store_id = app_current_store_id() AND status = 'OPEN' AND decided_by IS NULL);
CREATE POLICY appeals_update ON "store_appeals" FOR UPDATE
  USING (app_platform_access()) WITH CHECK (app_platform_access());
REVOKE DELETE, TRUNCATE ON "store_appeals" FROM zewar_app;
