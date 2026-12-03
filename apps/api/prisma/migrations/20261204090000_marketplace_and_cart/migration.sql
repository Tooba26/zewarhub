-- The buyer home page (a feed across stores) and the cart.

-- ---- Marketplace feed ------------------------------------------------------------------------------

-- Public pages read one store at a time, in that store's scope. The home page shows the newest
-- pieces from every store, so this narrow function finds which ones: IDs only, and only published
-- products of approved stores. Their details are then read in each store's own scope, exactly as on
-- the store's page. It runs with the owner's rights.
CREATE FUNCTION app_public_feed(p_after uuid, p_limit int, p_type "StoreType")
  RETURNS TABLE (product_id uuid, store_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.store_id
    FROM "products" p JOIN "stores" s ON s.id = p.store_id
   WHERE p.status = 'PUBLISHED' AND s.status = 'APPROVED'
     AND (p_after IS NULL OR p.id < p_after)
     AND (p_type IS NULL OR p.product_type = p_type)
   ORDER BY p.id DESC
   LIMIT LEAST(GREATEST(p_limit, 1), 49)
$$;
REVOKE ALL ON FUNCTION app_public_feed(uuid, int, "StoreType") FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_public_feed(uuid, int, "StoreType") TO zewar_app;

CREATE INDEX products_published_feed_idx ON "products"(id DESC) WHERE status = 'PUBLISHED';

-- ---- Cart -----------------------------------------------------------------------------------------

CREATE TABLE "cart_items" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cart_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "cart_items_user_id_created_at_idx" ON "cart_items"("user_id", "created_at");
CREATE UNIQUE INDEX "cart_items_user_id_variant_id_key" ON "cart_items"("user_id", "variant_id");

ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- The option and the product both belong to the store named beside them. When a store removes
-- either, it leaves carts too.
ALTER TABLE "cart_items" ADD CONSTRAINT cart_items_product_fkey
  FOREIGN KEY (product_id, store_id) REFERENCES "products"(id, store_id) ON DELETE CASCADE;
ALTER TABLE "cart_items" ADD CONSTRAINT cart_items_variant_fkey
  FOREIGN KEY (variant_id, store_id) REFERENCES "product_variants"(id, store_id) ON DELETE CASCADE;
ALTER TABLE "cart_items" ADD CONSTRAINT cart_items_quantity_check CHECK (quantity BETWEEN 1 AND 10);

-- Only the customer sees or changes their cart. Stores see orders, never carts.
ALTER TABLE "cart_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY cart_items_owner ON "cart_items" FOR ALL
  USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());
REVOKE TRUNCATE ON "cart_items" FROM zewar_app;
