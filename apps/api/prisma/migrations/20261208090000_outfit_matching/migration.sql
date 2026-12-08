-- Outfit matching (M15): a customer's dress, what was understood from it, and the jewellery matched
-- to it. An outfit belongs to one signed-in customer, or to one browser that holds its key. No
-- store reads it, and platform staff do not either.

-- CreateEnum
CREATE TYPE "OutfitStatus" AS ENUM ('AWAITING_UPLOAD', 'ANALYSING', 'NEEDS_RETAKE', 'READY', 'MATCHING', 'MATCHED', 'FAILED');

-- CreateEnum
CREATE TYPE "OutfitMatchStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "outfit_analyses" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID,
    "guest_key" TEXT,
    "status" "OutfitStatus" NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "description" TEXT,
    "photo_type" TEXT,
    "photo_bytes" INTEGER,
    "photo_key" TEXT,
    "photo_deleted_at" TIMESTAMPTZ(6),
    "retake_reason" TEXT,
    "occasion" "Occasion",
    "budget_minor" BIGINT,
    "slots" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "analysis" JSONB,
    "confirmed" JSONB,
    "confirmed_at" TIMESTAMPTZ(6),
    "model" TEXT,
    "cost_micros" BIGINT NOT NULL DEFAULT 0,
    "kept_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "outfit_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outfit_matches" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "outfit_id" UUID NOT NULL,
    "status" "OutfitMatchStatus" NOT NULL DEFAULT 'PENDING',
    "results" JSONB,
    "used_ai" BOOLEAN NOT NULL DEFAULT false,
    "model" TEXT,
    "cost_micros" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "outfit_matches_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "saved_looks" ADD COLUMN "outfit_id" UUID;

-- CreateIndex
CREATE INDEX "outfit_analyses_user_id_created_at_idx" ON "outfit_analyses"("user_id", "created_at");
CREATE INDEX "outfit_analyses_guest_key_idx" ON "outfit_analyses"("guest_key");
CREATE INDEX "outfit_analyses_expires_at_idx" ON "outfit_analyses"("expires_at");
CREATE INDEX "outfit_matches_outfit_id_created_at_idx" ON "outfit_matches"("outfit_id", "created_at");

-- AddForeignKey
ALTER TABLE "outfit_analyses" ADD CONSTRAINT "outfit_analyses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "outfit_matches" ADD CONSTRAINT "outfit_matches_outfit_id_fkey" FOREIGN KEY ("outfit_id") REFERENCES "outfit_analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "saved_looks" ADD CONSTRAINT "saved_looks_outfit_id_fkey" FOREIGN KEY ("outfit_id") REFERENCES "outfit_analyses"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Exactly one owner: a customer, or a browser's key (stored only as its SHA-256).
ALTER TABLE "outfit_analyses" ADD CONSTRAINT outfit_analyses_owner_check
  CHECK ((user_id IS NULL) <> (guest_key IS NULL) AND (guest_key IS NULL OR guest_key ~ '^[0-9a-f]{64}$'));
ALTER TABLE "outfit_analyses" ADD CONSTRAINT outfit_analyses_text_check CHECK (
  length(coalesce(description, '')) <= 600 AND locale IN ('en', 'ur')
  AND slots <@ ARRAY['NECK', 'EARS', 'HEAD', 'NOSE', 'HANDS', 'FEET']::text[]
  AND (retake_reason IS NULL OR retake_reason IN ('BLURRY', 'DARK', 'TOO_SMALL', 'NO_GARMENT', 'UNREADABLE'))
  AND (budget_minor IS NULL OR budget_minor > 0)
);

-- ---- Row-level security --------------------------------------------------------------------------

-- Set by the API from the `x-outfit-key` header, hashed, for browsers without an account.
CREATE FUNCTION app_current_guest_key() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.guest_key', true), '')
$$;

ALTER TABLE "outfit_analyses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "outfit_matches" ENABLE ROW LEVEL SECURITY;

-- Only the owner sees or changes an outfit. A customer who signs in while holding a browser's key
-- can take that outfit into their account: the old row passes by its key, the new one by their ID.
CREATE POLICY outfit_analyses_owner ON "outfit_analyses" FOR ALL
  USING ((user_id IS NOT NULL AND user_id = app_current_user_id())
      OR (guest_key IS NOT NULL AND guest_key = app_current_guest_key()))
  WITH CHECK ((user_id IS NOT NULL AND user_id = app_current_user_id())
      OR (guest_key IS NOT NULL AND guest_key = app_current_guest_key()));

-- The hourly clean-up deletes photos past their time. It sees expired outfits only, and nothing
-- else about anyone.
CREATE POLICY outfit_analyses_expired_select ON "outfit_analyses" FOR SELECT
  USING (app_platform_access() AND expires_at < now());
CREATE POLICY outfit_analyses_expired_update ON "outfit_analyses" FOR UPDATE
  USING (app_platform_access() AND expires_at < now()) WITH CHECK (app_platform_access());
CREATE POLICY outfit_analyses_expired_delete ON "outfit_analyses" FOR DELETE
  USING (app_platform_access() AND expires_at < now());

-- A match is visible to whoever can see its outfit: the check runs under the outfit's own policy.
CREATE POLICY outfit_matches_owner ON "outfit_matches" FOR ALL
  USING (EXISTS (SELECT 1 FROM "outfit_analyses" a WHERE a.id = outfit_id))
  WITH CHECK (EXISTS (SELECT 1 FROM "outfit_analyses" a WHERE a.id = outfit_id));

REVOKE TRUNCATE ON "outfit_analyses" FROM zewar_app;
REVOKE TRUNCATE ON "outfit_matches" FROM zewar_app;

-- ---- Candidates ----------------------------------------------------------------------------------

-- Matching looks across stores, so this narrow function finds the candidates: pieces with a drafted
-- style profile that are published, in an approved store, of a wanted kind, and have an option that
-- is in stock, priced, within the budget and not frozen for an out-of-date metal rate. It returns
-- only how each piece looks and that option's price, never seller text. Each piece is read again in
-- its own store's public scope before it is shown. It runs with the owner's rights.
CREATE FUNCTION app_outfit_candidates(p_pieces "PieceType"[], p_max_minor bigint, p_limit int)
  RETURNS TABLE (
    product_id uuid, store_id uuid, piece_types "PieceType"[], metal_tone "MetalTone",
    style_family "StyleFamily", heaviness "Heaviness", necklace_length "NecklaceLength",
    earring_type "EarringType", occasions "Occasion"[], stone_colours "ColourFamily"[],
    measured_colours jsonb, price_minor bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT sp.product_id, sp.store_id, sp.piece_types, sp.metal_tone, sp.style_family, sp.heaviness,
         sp.necklace_length, sp.earring_type, sp.occasions, sp.stone_colours, sp.measured_colours,
         o.price_minor
    FROM "product_style_profiles" sp
    JOIN "products" p ON p.id = sp.product_id AND p.status = 'PUBLISHED'
    JOIN "stores" s ON s.id = p.store_id AND s.status = 'APPROVED'
    CROSS JOIN LATERAL (
      SELECT min(v.price_minor) AS price_minor
        FROM "product_variants" v
        JOIN "inventory_levels" i ON i.variant_id = v.id
       WHERE v.product_id = p.id AND v.price_minor > 0 AND i.on_hand - i.reserved > 0
         AND (p_max_minor IS NULL OR v.price_minor <= p_max_minor)
         AND NOT EXISTS (
           SELECT 1 FROM "pricing_rules" r
            WHERE r.variant_id = v.id AND r.enabled
              AND (SELECT c.status FROM "price_calculations" c
                    WHERE c.variant_id = v.id ORDER BY c.created_at DESC, c.id DESC LIMIT 1) = 'FROZEN')
    ) o
   WHERE sp.status = 'DRAFTED' AND sp.piece_types && p_pieces AND o.price_minor IS NOT NULL
   ORDER BY sp.product_id DESC
   LIMIT LEAST(GREATEST(p_limit, 1), 200)
$$;
REVOKE ALL ON FUNCTION app_outfit_candidates("PieceType"[], bigint, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_outfit_candidates("PieceType"[], bigint, int) TO zewar_app;
