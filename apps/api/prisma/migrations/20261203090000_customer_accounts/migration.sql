-- Customer accounts (M13): addresses, wishlist and saved looks. All of it belongs to one signed-in
-- customer. No store reads it, and platform staff do not either: support works from what the
-- customer shows them, and the customer can download all of it themselves.

-- CreateTable
CREATE TABLE "customer_addresses" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "recipient_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "line1" TEXT NOT NULL,
    "line2" TEXT,
    "city" TEXT NOT NULL,
    "province" "Province" NOT NULL,
    "postal_code" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customer_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wishlist_items" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wishlist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_looks" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "saved_looks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_look_items" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "look_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_look_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_addresses_user_id_idx" ON "customer_addresses"("user_id");
CREATE INDEX "wishlist_items_user_id_created_at_idx" ON "wishlist_items"("user_id", "created_at");
CREATE UNIQUE INDEX "wishlist_items_user_id_product_id_key" ON "wishlist_items"("user_id", "product_id");
CREATE INDEX "saved_looks_user_id_created_at_idx" ON "saved_looks"("user_id", "created_at");
CREATE UNIQUE INDEX "saved_look_items_look_id_product_id_key" ON "saved_look_items"("look_id", "product_id");

-- AddForeignKey
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "saved_looks" ADD CONSTRAINT "saved_looks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "saved_look_items" ADD CONSTRAINT "saved_look_items_look_id_fkey" FOREIGN KEY ("look_id") REFERENCES "saved_looks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A saved piece is a product of the store named beside it. When a store removes a product, it
-- leaves the customer's lists too.
ALTER TABLE "wishlist_items" ADD CONSTRAINT wishlist_items_product_fkey
  FOREIGN KEY (product_id, store_id) REFERENCES "products"(id, store_id) ON DELETE CASCADE;
ALTER TABLE "saved_look_items" ADD CONSTRAINT saved_look_items_product_fkey
  FOREIGN KEY (product_id, store_id) REFERENCES "products"(id, store_id) ON DELETE CASCADE;

-- An item belongs to a look of the same customer.
ALTER TABLE "saved_looks" ADD CONSTRAINT saved_looks_id_user_key UNIQUE (id, user_id);
ALTER TABLE "saved_look_items" ADD CONSTRAINT saved_look_items_look_user_fkey
  FOREIGN KEY (look_id, user_id) REFERENCES "saved_looks"(id, user_id) ON DELETE CASCADE;

-- At most one default address per customer.
CREATE UNIQUE INDEX customer_addresses_one_default
  ON "customer_addresses"(user_id) WHERE is_default;

ALTER TABLE "customer_addresses" ADD CONSTRAINT customer_addresses_text_check CHECK (
  length(label) BETWEEN 1 AND 40 AND length(recipient_name) BETWEEN 1 AND 120
  AND length(line1) BETWEEN 1 AND 200 AND length(coalesce(line2, '')) <= 200
  AND length(city) BETWEEN 1 AND 80 AND length(coalesce(postal_code, '')) <= 10
);
ALTER TABLE "saved_looks" ADD CONSTRAINT saved_looks_text_check CHECK (
  length(name) BETWEEN 1 AND 80 AND length(coalesce(note, '')) <= 500
);

-- ---- Row-level security --------------------------------------------------------------------------

-- Only the customer, in their own session, sees or changes these rows. A store context or the
-- platform path gives no access.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customer_addresses', 'wishlist_items', 'saved_looks', 'saved_look_items'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id())',
      t || '_owner', t);
    EXECUTE format('REVOKE TRUNCATE ON %I FROM zewar_app', t);
  END LOOP;
END $$;
