-- CreateEnum
CREATE TYPE "FilePurpose" AS ENUM ('VERIFICATION_DOCUMENT');

-- CreateEnum
CREATE TYPE "FileStatus" AS ENUM ('AWAITING_UPLOAD', 'SCANNING', 'CLEAN', 'REJECTED');

-- CreateTable
CREATE TABLE "stored_files" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "purpose" "FilePurpose" NOT NULL,
    "file_name" TEXT NOT NULL,
    "declared_type" TEXT NOT NULL,
    "detected_type" TEXT,
    "size_bytes" INTEGER NOT NULL,
    "sha256" TEXT,
    "status" "FileStatus" NOT NULL DEFAULT 'AWAITING_UPLOAD',
    "reject_reason" TEXT,
    "storage_key" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "scanned_at" TIMESTAMPTZ(6),

    CONSTRAINT "stored_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_access_logs" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "file_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "accessed_by" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "ip_address" TEXT,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_access_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stored_files_store_id_created_at_idx" ON "stored_files"("store_id", "created_at");

-- CreateIndex
CREATE INDEX "document_access_logs_file_id_occurred_at_idx" ON "document_access_logs"("file_id", "occurred_at");

-- CreateIndex
CREATE INDEX "document_access_logs_store_id_occurred_at_idx" ON "document_access_logs"("store_id", "occurred_at");

-- AddForeignKey
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Row-level security, as for the other store tables (see the stores_and_access migration).
ALTER TABLE "stored_files" ENABLE ROW LEVEL SECURITY;
CREATE POLICY files_select ON "stored_files" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY files_insert ON "stored_files" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
CREATE POLICY files_update ON "stored_files" FOR UPDATE
  USING (store_id = app_current_store_id()) WITH CHECK (store_id = app_current_store_id());

-- The access log is append-only, like the audit log. Staff reading a document write to it through
-- the platform path, so inserts are allowed there too.
ALTER TABLE "document_access_logs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY access_logs_select ON "document_access_logs" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY access_logs_insert ON "document_access_logs" FOR INSERT
  WITH CHECK (store_id = app_current_store_id() OR app_platform_access());
REVOKE UPDATE, DELETE, TRUNCATE ON "document_access_logs" FROM zewar_app;
REVOKE DELETE, TRUNCATE ON "stored_files" FROM zewar_app;
