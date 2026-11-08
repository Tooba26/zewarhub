-- CreateEnum
CREATE TYPE "StoreType" AS ENUM ('FINE_JEWELLERY', 'ARTIFICIAL_JEWELLERY', 'HANDMADE_ART');

-- CreateEnum
CREATE TYPE "StoreStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'MORE_INFO_REQUIRED', 'APPROVED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "StoreRole" AS ENUM ('OWNER', 'MANAGER', 'CATALOG_STAFF', 'ANALYST');

-- CreateTable
CREATE TABLE "stores" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "name" TEXT NOT NULL,
    "store_type" "StoreType" NOT NULL,
    "status" "StoreStatus" NOT NULL DEFAULT 'DRAFT',
    "country_code" CHAR(2) NOT NULL DEFAULT 'PK',
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Karachi',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_memberships" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "StoreRole" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_invitations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "StoreRole" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "invited_by" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "store_memberships_user_id_idx" ON "store_memberships"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "store_memberships_store_id_user_id_key" ON "store_memberships"("store_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_invitations_token_hash_key" ON "staff_invitations"("token_hash");

-- CreateIndex
CREATE INDEX "staff_invitations_store_id_idx" ON "staff_invitations"("store_id");

-- AddForeignKey
ALTER TABLE "store_memberships" ADD CONSTRAINT "store_memberships_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_memberships" ADD CONSTRAINT "store_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_invitations" ADD CONSTRAINT "staff_invitations_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---- Row-level security ------------------------------------------------------------------------
-- The third, independent layer of tenant isolation, after the route guard and scoped data access.
-- The API sets these values per transaction with set_config(..., true), so they never leak between
-- requests that share a pooled connection. With nothing set, no store row is visible.

CREATE FUNCTION app_current_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE FUNCTION app_current_store_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.store_id', true), '')::uuid
$$;

-- Set only by the API's audited platform-staff path, never from request input.
CREATE FUNCTION app_platform_access() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT current_setting('app.platform_access', true) = 'on'
$$;

ALTER TABLE "stores" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "store_memberships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_invitations" ENABLE ROW LEVEL SECURITY;

CREATE POLICY stores_select ON "stores" FOR SELECT USING (
  id = app_current_store_id()
  OR app_platform_access()
  OR EXISTS (
    SELECT 1 FROM "store_memberships" m
    WHERE m.store_id = "stores".id AND m.user_id = app_current_user_id()
  )
);
CREATE POLICY stores_insert ON "stores" FOR INSERT WITH CHECK (created_by = app_current_user_id());
CREATE POLICY stores_update ON "stores" FOR UPDATE
  USING (id = app_current_store_id() OR app_platform_access())
  WITH CHECK (id = app_current_store_id() OR app_platform_access());
-- No delete policy: stores are never deleted by the application.

CREATE POLICY memberships_select ON "store_memberships" FOR SELECT USING (
  store_id = app_current_store_id() OR user_id = app_current_user_id() OR app_platform_access()
);
CREATE POLICY memberships_insert ON "store_memberships" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
CREATE POLICY memberships_update ON "store_memberships" FOR UPDATE
  USING (store_id = app_current_store_id()) WITH CHECK (store_id = app_current_store_id());
CREATE POLICY memberships_delete ON "store_memberships" FOR DELETE
  USING (store_id = app_current_store_id());

CREATE POLICY invitations_select ON "staff_invitations" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY invitations_insert ON "staff_invitations" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
CREATE POLICY invitations_update ON "staff_invitations" FOR UPDATE
  USING (store_id = app_current_store_id()) WITH CHECK (store_id = app_current_store_id());

-- Someone accepting an invitation is not yet a member, so no store is set. This narrow function
-- finds which store a token belongs to, and nothing else. It runs with the owner's rights.
CREATE FUNCTION app_invitation_store(p_token_hash text) RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT store_id FROM "staff_invitations"
  WHERE token_hash = p_token_hash AND accepted_at IS NULL AND revoked_at IS NULL
    AND expires_at > now()
$$;
REVOKE ALL ON FUNCTION app_invitation_store(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_invitation_store(text) TO zewar_app;

-- Memberships and invitations are never deleted wholesale by the application.
REVOKE TRUNCATE ON "stores", "store_memberships", "staff_invitations" FROM zewar_app;
