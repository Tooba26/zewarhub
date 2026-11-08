-- CreateEnum
CREATE TYPE "BusinessKind" AS ENUM ('SOLE_PROPRIETOR', 'PARTNERSHIP', 'COMPANY');

-- CreateEnum
CREATE TYPE "Province" AS ENUM ('PUNJAB', 'SINDH', 'KHYBER_PAKHTUNKHWA', 'BALOCHISTAN', 'ISLAMABAD', 'GILGIT_BALTISTAN', 'AZAD_KASHMIR');

-- CreateEnum
CREATE TYPE "DocumentKind" AS ENUM ('CNIC_FRONT', 'CNIC_BACK', 'PROOF_OF_ADDRESS', 'TAX_REGISTRATION');

-- CreateEnum
CREATE TYPE "SensitiveField" AS ENUM ('CNIC', 'NTN');

-- CreateEnum
CREATE TYPE "ActorKind" AS ENUM ('OWNER', 'STAFF');

-- AlterTable
ALTER TABLE "stores" ADD COLUMN     "status_changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "store_applications" (
    "store_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "store_types" "StoreType"[],
    "legal_name" TEXT,
    "business_kind" "BusinessKind",
    "description" TEXT,
    "years_in_business" INTEGER,
    "province" "Province",
    "city" TEXT,
    "address_line" TEXT,
    "has_physical_shop" BOOLEAN,
    "contact_phone" TEXT,
    "contact_email" TEXT,
    "website" TEXT,
    "instagram" TEXT,
    "facebook" TEXT,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "store_applications_pkey" PRIMARY KEY ("store_id")
);

-- CreateTable
CREATE TABLE "application_documents" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "kind" "DocumentKind" NOT NULL,
    "file_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_sensitive_fields" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "field" "SensitiveField" NOT NULL,
    "ciphertext" BYTEA NOT NULL,
    "iv" BYTEA NOT NULL,
    "auth_tag" BYTEA NOT NULL,
    "key_version" INTEGER NOT NULL,
    "blind_index" TEXT NOT NULL,
    "last4" TEXT NOT NULL,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "store_sensitive_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_submissions" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "submitted_by" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_status_events" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "from_status" "StoreStatus" NOT NULL,
    "to_status" "StoreStatus" NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "actor_kind" "ActorKind" NOT NULL,
    "reason" TEXT,
    "submission_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_status_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "information_requests" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "requested_by" UUID NOT NULL,
    "message" TEXT NOT NULL,
    "items" TEXT[],
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),
    "resolved_submission_id" UUID,

    CONSTRAINT "information_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_assignments" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "released_at" TIMESTAMPTZ(6),

    CONSTRAINT "review_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_notes" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "application_documents_file_id_idx" ON "application_documents"("file_id");

-- CreateIndex
CREATE UNIQUE INDEX "application_documents_store_id_kind_key" ON "application_documents"("store_id", "kind");

-- CreateIndex
CREATE INDEX "store_sensitive_fields_field_blind_index_idx" ON "store_sensitive_fields"("field", "blind_index");

-- CreateIndex
CREATE UNIQUE INDEX "store_sensitive_fields_store_id_field_key" ON "store_sensitive_fields"("store_id", "field");

-- CreateIndex
CREATE UNIQUE INDEX "application_submissions_store_id_number_key" ON "application_submissions"("store_id", "number");

-- CreateIndex
CREATE INDEX "store_status_events_store_id_created_at_idx" ON "store_status_events"("store_id", "created_at");

-- CreateIndex
CREATE INDEX "information_requests_store_id_created_at_idx" ON "information_requests"("store_id", "created_at");

-- CreateIndex
CREATE INDEX "review_assignments_store_id_assigned_at_idx" ON "review_assignments"("store_id", "assigned_at");

-- CreateIndex
CREATE INDEX "review_notes_store_id_created_at_idx" ON "review_notes"("store_id", "created_at");

-- AddForeignKey
ALTER TABLE "store_applications" ADD CONSTRAINT "store_applications_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_documents" ADD CONSTRAINT "application_documents_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_documents" ADD CONSTRAINT "application_documents_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "stored_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_sensitive_fields" ADD CONSTRAINT "store_sensitive_fields_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_submissions" ADD CONSTRAINT "application_submissions_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_status_events" ADD CONSTRAINT "store_status_events_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_status_events" ADD CONSTRAINT "store_status_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "information_requests" ADD CONSTRAINT "information_requests_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_assignments" ADD CONSTRAINT "review_assignments_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_assignments" ADD CONSTRAINT "review_assignments_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_notes" ADD CONSTRAINT "review_notes_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_notes" ADD CONSTRAINT "review_notes_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---- Row-level security ------------------------------------------------------------------------
-- As for the other store tables: a store sees its own rows, and platform staff see them only
-- through the audited platform path. Staff-only tables have no store policy at all.

ALTER TABLE "store_applications" ENABLE ROW LEVEL SECURITY;
CREATE POLICY applications_select ON "store_applications" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY applications_insert ON "store_applications" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
CREATE POLICY applications_update ON "store_applications" FOR UPDATE
  USING (store_id = app_current_store_id()) WITH CHECK (store_id = app_current_store_id());

ALTER TABLE "application_documents" ENABLE ROW LEVEL SECURITY;
CREATE POLICY app_documents_select ON "application_documents" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY app_documents_insert ON "application_documents" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
CREATE POLICY app_documents_update ON "application_documents" FOR UPDATE
  USING (store_id = app_current_store_id()) WITH CHECK (store_id = app_current_store_id());
CREATE POLICY app_documents_delete ON "application_documents" FOR DELETE
  USING (store_id = app_current_store_id());

ALTER TABLE "store_sensitive_fields" ENABLE ROW LEVEL SECURITY;
CREATE POLICY sensitive_select ON "store_sensitive_fields" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY sensitive_insert ON "store_sensitive_fields" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
CREATE POLICY sensitive_update ON "store_sensitive_fields" FOR UPDATE
  USING (store_id = app_current_store_id()) WITH CHECK (store_id = app_current_store_id());
CREATE POLICY sensitive_delete ON "store_sensitive_fields" FOR DELETE
  USING (store_id = app_current_store_id());

-- Submissions are immutable: no update or delete for the application at all.
ALTER TABLE "application_submissions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY submissions_select ON "application_submissions" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY submissions_insert ON "application_submissions" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
REVOKE UPDATE, DELETE, TRUNCATE ON "application_submissions" FROM zewar_app;

-- Status events are append-only. Owners write their own submissions; staff write the rest.
ALTER TABLE "store_status_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY status_events_select ON "store_status_events" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY status_events_insert ON "store_status_events" FOR INSERT WITH CHECK (
  (store_id = app_current_store_id() AND actor_kind = 'OWNER' AND actor_user_id = app_current_user_id())
  OR (app_platform_access() AND actor_kind = 'STAFF' AND actor_user_id = app_current_user_id())
);
REVOKE UPDATE, DELETE, TRUNCATE ON "store_status_events" FROM zewar_app;

ALTER TABLE "information_requests" ENABLE ROW LEVEL SECURITY;
CREATE POLICY info_requests_select ON "information_requests" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY info_requests_insert ON "information_requests" FOR INSERT
  WITH CHECK (app_platform_access());
-- The store marks a request answered when it submits again.
CREATE POLICY info_requests_update ON "information_requests" FOR UPDATE
  USING (store_id = app_current_store_id()) WITH CHECK (store_id = app_current_store_id());
REVOKE DELETE, TRUNCATE ON "information_requests" FROM zewar_app;

ALTER TABLE "review_assignments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY assignments_all ON "review_assignments" FOR ALL
  USING (app_platform_access()) WITH CHECK (app_platform_access());
REVOKE DELETE, TRUNCATE ON "review_assignments" FROM zewar_app;

ALTER TABLE "review_notes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY notes_select ON "review_notes" FOR SELECT USING (app_platform_access());
CREATE POLICY notes_insert ON "review_notes" FOR INSERT
  WITH CHECK (app_platform_access() AND author_id = app_current_user_id());
REVOKE UPDATE, DELETE, TRUNCATE ON "review_notes" FROM zewar_app;

REVOKE TRUNCATE ON "store_applications", "application_documents", "store_sensitive_fields" FROM zewar_app;

-- ---- Status changes need a person -------------------------------------------------------------
-- A store's status can only change to an allowed next status, and only in the same transaction
-- as a status event naming the person who made the change. So no code path, including a future
-- screening job, can change a status silently. An event row written by this transaction has its
-- xmin set to this transaction's ID.
CREATE FUNCTION app_check_status_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;
  IF (OLD.status::text, NEW.status::text) NOT IN (
    ('DRAFT', 'SUBMITTED'), ('MORE_INFO_REQUIRED', 'SUBMITTED'), ('SUBMITTED', 'UNDER_REVIEW'),
    ('UNDER_REVIEW', 'MORE_INFO_REQUIRED'), ('UNDER_REVIEW', 'APPROVED'),
    ('UNDER_REVIEW', 'REJECTED'), ('APPROVED', 'SUSPENDED'), ('SUSPENDED', 'UNDER_REVIEW'),
    ('SUSPENDED', 'REJECTED'), ('REJECTED', 'UNDER_REVIEW')
  ) THEN
    RAISE EXCEPTION 'store status cannot change from % to %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "store_status_events" e
    WHERE e.store_id = NEW.id AND e.from_status = OLD.status AND e.to_status = NEW.status
      AND e.xmin = pg_current_xact_id()::xid
  ) THEN
    RAISE EXCEPTION 'store status change needs a status event in the same transaction'
      USING ERRCODE = 'check_violation';
  END IF;
  NEW.status_changed_at := now();
  RETURN NEW;
END
$$;

CREATE TRIGGER stores_status_change BEFORE UPDATE OF status ON "stores"
  FOR EACH ROW EXECUTE FUNCTION app_check_status_change();
