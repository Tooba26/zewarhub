-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'UNPUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "Metal" AS ENUM ('GOLD', 'SILVER', 'PLATINUM', 'PALLADIUM');

-- CreateEnum
CREATE TYPE "BaseMaterial" AS ENUM ('BRASS', 'COPPER', 'GERMAN_SILVER', 'ZINC_ALLOY', 'STAINLESS_STEEL', 'OTHER');

-- CreateEnum
CREATE TYPE "Plating" AS ENUM ('NONE', 'GOLD', 'ROSE_GOLD', 'SILVER', 'RHODIUM', 'OTHER');

-- CreateEnum
CREATE TYPE "MovementReason" AS ENUM ('RECEIVED', 'SOLD', 'RETURNED', 'DAMAGED', 'ADJUSTMENT');

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "slug" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "name_ur" TEXT NOT NULL,
    "product_types" "StoreType"[],
    "position" INTEGER NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "product_type" "StoreType" NOT NULL,
    "status" "ProductStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 0,
    "title_en" TEXT NOT NULL,
    "title_ur" TEXT,
    "description_en" TEXT,
    "description_ur" TEXT,
    "category_id" UUID,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_by" UUID NOT NULL,
    "updated_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "published_at" TIMESTAMPTZ(6),

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_variants" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "product_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "label" TEXT,
    "sku" TEXT,
    "price_minor" BIGINT NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "size" TEXT,
    "gross_weight_mg" INTEGER,
    "net_weight_mg" INTEGER,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_jewellery_details" (
    "product_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "metal" "Metal",
    "fineness" INTEGER,
    "hallmark" TEXT,

    CONSTRAINT "product_jewellery_details_pkey" PRIMARY KEY ("product_id")
);

-- CreateTable
CREATE TABLE "product_gemstones" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "product_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "weight_points" INTEGER,
    "position" INTEGER NOT NULL,

    CONSTRAINT "product_gemstones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_artificial_details" (
    "product_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "base_material" "BaseMaterial",
    "plating" "Plating",
    "stones" TEXT,

    CONSTRAINT "product_artificial_details_pkey" PRIMARY KEY ("product_id")
);

-- CreateTable
CREATE TABLE "product_artifact_details" (
    "product_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "material" TEXT,
    "length_mm" INTEGER,
    "width_mm" INTEGER,
    "height_mm" INTEGER,
    "maker" TEXT,
    "technique" TEXT,

    CONSTRAINT "product_artifact_details_pkey" PRIMARY KEY ("product_id")
);

-- CreateTable
CREATE TABLE "collections" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_products" (
    "collection_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,

    CONSTRAINT "collection_products_pkey" PRIMARY KEY ("collection_id","product_id")
);

-- CreateTable
CREATE TABLE "inventory_levels" (
    "variant_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "on_hand" INTEGER NOT NULL DEFAULT 0,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "low_threshold" INTEGER,
    "low_alerted" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inventory_levels_pkey" PRIMARY KEY ("variant_id")
);

-- CreateTable
CREATE TABLE "inventory_movements" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "variant_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" "MovementReason" NOT NULL,
    "note" TEXT,
    "on_hand_after" INTEGER NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

-- CreateIndex
CREATE INDEX "products_store_id_status_id_idx" ON "products"("store_id", "status", "id");

-- CreateIndex
CREATE UNIQUE INDEX "products_id_store_id_key" ON "products"("id", "store_id");

-- CreateIndex
CREATE INDEX "product_variants_product_id_position_idx" ON "product_variants"("product_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_id_store_id_key" ON "product_variants"("id", "store_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_jewellery_details_product_id_store_id_key" ON "product_jewellery_details"("product_id", "store_id");

-- CreateIndex
CREATE INDEX "product_gemstones_product_id_position_idx" ON "product_gemstones"("product_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "product_artificial_details_product_id_store_id_key" ON "product_artificial_details"("product_id", "store_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_artifact_details_product_id_store_id_key" ON "product_artifact_details"("product_id", "store_id");

-- CreateIndex
CREATE UNIQUE INDEX "collections_id_store_id_key" ON "collections"("id", "store_id");

-- CreateIndex
CREATE UNIQUE INDEX "collections_store_id_name_key" ON "collections"("store_id", "name");

-- CreateIndex
CREATE INDEX "collection_products_product_id_idx" ON "collection_products"("product_id");

-- CreateIndex
CREATE INDEX "inventory_levels_store_id_idx" ON "inventory_levels"("store_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_levels_variant_id_store_id_key" ON "inventory_levels"("variant_id", "store_id");

-- CreateIndex
CREATE INDEX "inventory_movements_variant_id_created_at_idx" ON "inventory_movements"("variant_id", "created_at");

-- CreateIndex
CREATE INDEX "inventory_movements_store_id_created_at_idx" ON "inventory_movements"("store_id", "created_at");

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_product_id_store_id_fkey" FOREIGN KEY ("product_id", "store_id") REFERENCES "products"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_jewellery_details" ADD CONSTRAINT "product_jewellery_details_product_id_store_id_fkey" FOREIGN KEY ("product_id", "store_id") REFERENCES "products"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_gemstones" ADD CONSTRAINT "product_gemstones_product_id_store_id_fkey" FOREIGN KEY ("product_id", "store_id") REFERENCES "products"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_artificial_details" ADD CONSTRAINT "product_artificial_details_product_id_store_id_fkey" FOREIGN KEY ("product_id", "store_id") REFERENCES "products"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_artifact_details" ADD CONSTRAINT "product_artifact_details_product_id_store_id_fkey" FOREIGN KEY ("product_id", "store_id") REFERENCES "products"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_products" ADD CONSTRAINT "collection_products_collection_id_store_id_fkey" FOREIGN KEY ("collection_id", "store_id") REFERENCES "collections"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_products" ADD CONSTRAINT "collection_products_product_id_store_id_fkey" FOREIGN KEY ("product_id", "store_id") REFERENCES "products"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_levels" ADD CONSTRAINT "inventory_levels_variant_id_store_id_fkey" FOREIGN KEY ("variant_id", "store_id") REFERENCES "product_variants"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_variant_id_store_id_fkey" FOREIGN KEY ("variant_id", "store_id") REFERENCES "product_variants"("id", "store_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_store_id_sku_key" ON "product_variants"("store_id", "sku");

-- ---- Value checks ---------------------------------------------------------------------------------
-- The API validates every input; these hold the invariants even for code that forgets to.

ALTER TABLE "product_variants"
  ADD CONSTRAINT "product_variants_price_check" CHECK (price_minor >= 0),
  ADD CONSTRAINT "product_variants_weights_check" CHECK (
    (gross_weight_mg IS NULL OR gross_weight_mg >= 0)
    AND (net_weight_mg IS NULL OR net_weight_mg >= 0)
    AND (gross_weight_mg IS NULL OR net_weight_mg IS NULL OR net_weight_mg <= gross_weight_mg)
  ),
  ADD CONSTRAINT "product_variants_sku_upper_check" CHECK (sku IS NULL OR sku = upper(sku));
ALTER TABLE "product_jewellery_details"
  ADD CONSTRAINT "product_jewellery_details_fineness_check" CHECK (fineness IS NULL OR fineness BETWEEN 1 AND 999);
ALTER TABLE "product_gemstones"
  ADD CONSTRAINT "product_gemstones_count_check" CHECK (count >= 1 AND (weight_points IS NULL OR weight_points >= 0));
ALTER TABLE "inventory_levels"
  ADD CONSTRAINT "inventory_levels_values_check" CHECK (
    on_hand >= 0 AND reserved >= 0 AND (low_threshold IS NULL OR low_threshold >= 0)
  );
ALTER TABLE "inventory_movements"
  ADD CONSTRAINT "inventory_movements_values_check" CHECK (delta <> 0 AND on_hand_after >= 0);

-- ---- Categories -----------------------------------------------------------------------------------
-- Global, in both languages. The application can read them but never change them.

INSERT INTO "categories" ("slug", "name_en", "name_ur", "product_types", "position") VALUES
  ('rings', 'Rings', 'انگوٹھیاں', '{FINE_JEWELLERY,ARTIFICIAL_JEWELLERY,HANDMADE_ART}', 1),
  ('necklaces', 'Necklaces', 'ہار', '{FINE_JEWELLERY,ARTIFICIAL_JEWELLERY,HANDMADE_ART}', 2),
  ('earrings', 'Earrings and jhumkay', 'بالیاں اور جھمکے', '{FINE_JEWELLERY,ARTIFICIAL_JEWELLERY,HANDMADE_ART}', 3),
  ('bangles-bracelets', 'Bangles and bracelets', 'چوڑیاں اور کنگن', '{FINE_JEWELLERY,ARTIFICIAL_JEWELLERY,HANDMADE_ART}', 4),
  ('pendants-lockets', 'Pendants and lockets', 'لاکٹ', '{FINE_JEWELLERY,ARTIFICIAL_JEWELLERY,HANDMADE_ART}', 5),
  ('sets', 'Jewellery sets', 'زیورات کے سیٹ', '{FINE_JEWELLERY,ARTIFICIAL_JEWELLERY,HANDMADE_ART}', 6),
  ('nose-pins', 'Nose pins and nath', 'لونگ اور نتھ', '{FINE_JEWELLERY,ARTIFICIAL_JEWELLERY,HANDMADE_ART}', 7),
  ('anklets', 'Anklets', 'پازیب', '{FINE_JEWELLERY,ARTIFICIAL_JEWELLERY,HANDMADE_ART}', 8),
  ('tikka-jhoomar', 'Maang tikka and jhoomar', 'ماتھا پٹی اور جھومر', '{FINE_JEWELLERY,ARTIFICIAL_JEWELLERY,HANDMADE_ART}', 9),
  ('chains', 'Chains', 'زنجیریں', '{FINE_JEWELLERY,ARTIFICIAL_JEWELLERY}', 10),
  ('mens', 'Men''s jewellery', 'مردانہ زیورات', '{FINE_JEWELLERY,ARTIFICIAL_JEWELLERY,HANDMADE_ART}', 11),
  ('wall-art', 'Wall art and calligraphy', 'دیواری فن اور خطاطی', '{HANDMADE_ART}', 12),
  ('home-decor', 'Home decor', 'گھر کی سجاوٹ', '{HANDMADE_ART}', 13),
  ('pottery-ceramics', 'Pottery and ceramics', 'ظروف سازی', '{HANDMADE_ART}', 14),
  ('textile-embroidery', 'Textile and embroidery', 'کڑھائی اور کپڑا', '{HANDMADE_ART}', 15),
  ('woodwork', 'Woodwork', 'لکڑی کا کام', '{HANDMADE_ART}', 16),
  ('other-handmade', 'Other handmade art', 'دیگر دستکاری', '{HANDMADE_ART}', 17);

ALTER TABLE "categories" ENABLE ROW LEVEL SECURITY;
CREATE POLICY categories_select ON "categories" FOR SELECT USING (true);
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "categories" FROM zewar_app;

-- ---- Row-level security ----------------------------------------------------------------------------
-- A store sees and changes only its own rows; platform staff read through the audited path.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'products', 'product_variants', 'product_jewellery_details', 'product_gemstones',
    'product_artificial_details', 'product_artifact_details', 'collections',
    'collection_products', 'inventory_levels'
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

-- The stock ledger is append-only, and each entry names the person who made it.
ALTER TABLE "inventory_movements" ENABLE ROW LEVEL SECURITY;
CREATE POLICY inventory_movements_select ON "inventory_movements" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY inventory_movements_insert ON "inventory_movements" FOR INSERT
  WITH CHECK (store_id = app_current_store_id() AND actor_user_id = app_current_user_id());
REVOKE UPDATE, DELETE, TRUNCATE ON "inventory_movements" FROM zewar_app;

-- ---- Product lifecycle ---------------------------------------------------------------------------
-- Only the listed changes are allowed, and publishing needs an approved store. The store row is
-- read under the caller's own row-level security, so an unreadable store also refuses.

CREATE FUNCTION app_check_product_status() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  current_store_status "StoreStatus";
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'a product starts as a draft' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;
  IF (OLD.status::text, NEW.status::text) NOT IN (
    ('DRAFT', 'PUBLISHED'), ('UNPUBLISHED', 'PUBLISHED'), ('PUBLISHED', 'UNPUBLISHED'),
    ('DRAFT', 'ARCHIVED'), ('PUBLISHED', 'ARCHIVED'), ('UNPUBLISHED', 'ARCHIVED'),
    ('ARCHIVED', 'DRAFT')
  ) THEN
    RAISE EXCEPTION 'product status cannot change from % to %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'PUBLISHED' THEN
    SELECT status INTO current_store_status FROM stores WHERE id = NEW.store_id;
    IF current_store_status IS DISTINCT FROM 'APPROVED' THEN
      RAISE EXCEPTION 'only an approved store can publish products'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER products_status_check
  BEFORE INSERT OR UPDATE OF status ON "products"
  FOR EACH ROW EXECUTE FUNCTION app_check_product_status();

-- ---- Stock follows the ledger ----------------------------------------------------------------------
-- A level starts at zero and changes only in the same transaction as a ledger entry that ends at
-- the new level. A movement row written by this transaction has its xmin set to this transaction.

CREATE FUNCTION app_check_inventory_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.on_hand <> 0 THEN
      RAISE EXCEPTION 'stock starts at zero and grows through the ledger'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.on_hand = OLD.on_hand THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM inventory_movements m
    WHERE m.variant_id = NEW.variant_id
      AND m.on_hand_after = NEW.on_hand
      AND m.delta = NEW.on_hand - OLD.on_hand
      AND m.xmin = pg_current_xact_id()::xid
  ) THEN
    RAISE EXCEPTION 'stock can only change with a matching entry in the ledger'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER inventory_levels_ledger_check
  BEFORE INSERT OR UPDATE OF on_hand ON "inventory_levels"
  FOR EACH ROW EXECUTE FUNCTION app_check_inventory_change();
