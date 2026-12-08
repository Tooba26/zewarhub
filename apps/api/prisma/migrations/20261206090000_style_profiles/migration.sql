-- Style profiles (M14): how each piece looks, in fixed vocabularies, for outfit matching and filters.


-- CreateEnum
CREATE TYPE "PieceType" AS ENUM ('NECKLACE', 'CHOKER', 'PENDANT', 'CHAIN', 'EARRINGS', 'MAANG_TIKKA', 'MATHA_PATTI', 'JHOOMAR', 'NATH', 'NOSE_PIN', 'BANGLES', 'BRACELET', 'RING', 'HAATH_PHOOL', 'ANKLET', 'BROOCH');

-- CreateEnum
CREATE TYPE "MetalTone" AS ENUM ('YELLOW', 'ROSE', 'WHITE', 'ANTIQUE', 'OXIDISED', 'MIXED');

-- CreateEnum
CREATE TYPE "StyleFamily" AS ENUM ('KUNDAN', 'POLKI', 'JADAU', 'MEENAKARI', 'TEMPLE', 'PEARL', 'OXIDISED_TRIBAL', 'CONTEMPORARY', 'MINIMAL');

-- CreateEnum
CREATE TYPE "Heaviness" AS ENUM ('LIGHT', 'MEDIUM', 'HEAVY', 'BRIDAL');

-- CreateEnum
CREATE TYPE "NecklaceLength" AS ENUM ('CHOKER', 'COLLAR', 'PRINCESS', 'MATINEE', 'RANI_HAAR');

-- CreateEnum
CREATE TYPE "EarringType" AS ENUM ('STUDS', 'DROPS', 'JHUMKAY', 'CHANDBALI', 'HOOPS', 'BALIYAN', 'EAR_CUFFS');

-- CreateEnum
CREATE TYPE "Occasion" AS ENUM ('MEHNDI', 'BARAT', 'WALIMA', 'EID', 'PARTY', 'EVERYDAY');

-- CreateEnum
CREATE TYPE "ColourFamily" AS ENUM ('RED', 'MAROON', 'PINK', 'ORANGE', 'YELLOW', 'GREEN', 'TEAL', 'BLUE', 'NAVY', 'PURPLE', 'WHITE', 'BLACK', 'GREY', 'BROWN', 'GOLD', 'SILVER');

-- CreateEnum
CREATE TYPE "StyleProfileStatus" AS ENUM ('PENDING', 'DRAFTED', 'FAILED', 'NOT_APPLICABLE');

-- CreateTable
CREATE TABLE "product_style_profiles" (
    "product_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "status" "StyleProfileStatus" NOT NULL DEFAULT 'PENDING',
    "piece_types" "PieceType"[] DEFAULT ARRAY[]::"PieceType"[],
    "metal_tone" "MetalTone",
    "style_family" "StyleFamily",
    "heaviness" "Heaviness",
    "necklace_length" "NecklaceLength",
    "earring_type" "EarringType",
    "occasions" "Occasion"[] DEFAULT ARRAY[]::"Occasion"[],
    "stone_colours" "ColourFamily"[] DEFAULT ARRAY[]::"ColourFamily"[],
    "sources" JSONB NOT NULL DEFAULT '{}',
    "confidence" JSONB NOT NULL DEFAULT '{}',
    "seller_fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "measured_colours" JSONB NOT NULL DEFAULT '[]',
    "photos_measured" INTEGER NOT NULL DEFAULT 0,
    "input_hash" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "drafted_at" TIMESTAMPTZ(6),
    "reviewed_at" TIMESTAMPTZ(6),
    "reviewed_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_style_profiles_pkey" PRIMARY KEY ("product_id")
);

-- CreateIndex
CREATE INDEX "product_style_profiles_store_id_idx" ON "product_style_profiles"("store_id");

-- CreateIndex
CREATE INDEX "product_style_profiles_style_family_idx" ON "product_style_profiles"("style_family");

-- CreateIndex
CREATE INDEX "product_style_profiles_metal_tone_idx" ON "product_style_profiles"("metal_tone");

-- CreateIndex
CREATE UNIQUE INDEX "product_style_profiles_product_id_store_id_key" ON "product_style_profiles"("product_id", "store_id");

-- AddForeignKey
ALTER TABLE "product_style_profiles" ADD CONSTRAINT "product_style_profiles_product_id_store_id_fkey" FOREIGN KEY ("product_id", "store_id") REFERENCES "products"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Matching and filters ask "contains any of": GIN indexes answer that.
CREATE INDEX product_style_profiles_piece_types_idx ON "product_style_profiles" USING gin (piece_types);
CREATE INDEX product_style_profiles_occasions_idx ON "product_style_profiles" USING gin (occasions);
CREATE INDEX product_style_profiles_stone_colours_idx ON "product_style_profiles" USING gin (stone_colours);

ALTER TABLE "product_style_profiles" ADD CONSTRAINT product_style_profiles_seller_fields_check
  CHECK (seller_fields <@ ARRAY['pieceTypes', 'metalTone', 'styleFamily', 'heaviness',
    'necklaceLength', 'earringType', 'occasions', 'stoneColours']::text[]);
ALTER TABLE "product_style_profiles" ADD CONSTRAINT product_style_profiles_photos_check
  CHECK (photos_measured >= 0);

-- A store sees and changes only its own profiles, like the rest of the catalogue.
ALTER TABLE "product_style_profiles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY product_style_profiles_select ON "product_style_profiles" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY product_style_profiles_insert ON "product_style_profiles" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
CREATE POLICY product_style_profiles_update ON "product_style_profiles" FOR UPDATE
  USING (store_id = app_current_store_id()) WITH CHECK (store_id = app_current_store_id());
CREATE POLICY product_style_profiles_delete ON "product_style_profiles" FOR DELETE
  USING (store_id = app_current_store_id());
REVOKE TRUNCATE ON "product_style_profiles" FROM zewar_app;
