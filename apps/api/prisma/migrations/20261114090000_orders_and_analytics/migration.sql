-- CreateEnum
CREATE TYPE "DataSource" AS ENUM ('SEED', 'CHECKOUT');

-- CreateEnum
CREATE TYPE "StoreOrderStatus" AS ENUM ('PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "DemandKind" AS ENUM ('VIEW', 'WISHLIST', 'ENQUIRY');

-- CreateEnum
CREATE TYPE "ExportKind" AS ENUM ('ORDERS_CSV', 'DAILY_CSV', 'SUMMARY_PDF');

-- CreateEnum
CREATE TYPE "ExportStatus" AS ENUM ('QUEUED', 'RUNNING', 'READY', 'FAILED', 'EXPIRED');

-- CreateTable
CREATE TABLE "customers" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "data_source" "DataSource" NOT NULL,
    "user_id" UUID,
    "display_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "customer_id" UUID NOT NULL,
    "data_source" "DataSource" NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "total_minor" BIGINT NOT NULL,
    "placed_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "data_source" "DataSource" NOT NULL,
    "status" "PaymentStatus" NOT NULL,
    "provider" TEXT NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMPTZ(6),

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_orders" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "order_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "data_source" "DataSource" NOT NULL,
    "status" "StoreOrderStatus" NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "subtotal_minor" BIGINT NOT NULL,
    "commission_bps" INTEGER NOT NULL,
    "commission_minor" BIGINT NOT NULL,
    "placed_at" TIMESTAMPTZ(6) NOT NULL,
    "paid_at" TIMESTAMPTZ(6),

    CONSTRAINT "store_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_order_items" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_order_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "product_id" UUID,
    "variant_id" UUID,
    "sku" TEXT,
    "title_en" TEXT NOT NULL,
    "title_ur" TEXT,
    "unit_price_minor" BIGINT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "line_total_minor" BIGINT NOT NULL,

    CONSTRAINT "store_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_order_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "data_source" "DataSource" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "reason" TEXT,
    "refunded_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "demand_events" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "kind" "DemandKind" NOT NULL,
    "data_source" "DataSource" NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "demand_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_daily_metrics" (
    "store_id" UUID NOT NULL,
    "data_source" "DataSource" NOT NULL,
    "day" DATE NOT NULL,
    "gross_minor" BIGINT NOT NULL DEFAULT 0,
    "refunds_minor" BIGINT NOT NULL DEFAULT 0,
    "orders" INTEGER NOT NULL DEFAULT 0,
    "items_sold" INTEGER NOT NULL DEFAULT 0,
    "new_customers" INTEGER NOT NULL DEFAULT 0,
    "views" INTEGER NOT NULL DEFAULT 0,
    "wishlists" INTEGER NOT NULL DEFAULT 0,
    "enquiries" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "store_daily_metrics_pkey" PRIMARY KEY ("store_id","data_source","day")
);

-- CreateTable
CREATE TABLE "product_daily_metrics" (
    "store_id" UUID NOT NULL,
    "data_source" "DataSource" NOT NULL,
    "day" DATE NOT NULL,
    "product_id" UUID NOT NULL,
    "units" INTEGER NOT NULL DEFAULT 0,
    "sales_minor" BIGINT NOT NULL DEFAULT 0,
    "views" INTEGER NOT NULL DEFAULT 0,
    "wishlists" INTEGER NOT NULL DEFAULT 0,
    "enquiries" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "product_daily_metrics_pkey" PRIMARY KEY ("store_id","data_source","day","product_id")
);

-- CreateTable
CREATE TABLE "report_exports" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "requested_by" UUID NOT NULL,
    "kind" "ExportKind" NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "range_from" DATE NOT NULL,
    "range_to" DATE NOT NULL,
    "data_source" "DataSource",
    "status" "ExportStatus" NOT NULL DEFAULT 'QUEUED',
    "storage_key" TEXT,
    "file_name" TEXT,
    "size_bytes" INTEGER,
    "row_count" INTEGER,
    "error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),

    CONSTRAINT "report_exports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customers_user_id_key" ON "customers"("user_id");

-- CreateIndex
CREATE INDEX "orders_customer_id_idx" ON "orders"("customer_id");

-- CreateIndex
CREATE INDEX "payments_order_id_idx" ON "payments"("order_id");

-- CreateIndex
CREATE INDEX "store_orders_order_id_idx" ON "store_orders"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "store_orders_id_store_id_key" ON "store_orders"("id", "store_id");

-- CreateIndex
CREATE INDEX "store_order_items_store_order_id_idx" ON "store_order_items"("store_order_id");

-- CreateIndex
CREATE INDEX "refunds_store_order_id_idx" ON "refunds"("store_order_id");

-- CreateIndex
CREATE INDEX "report_exports_store_id_created_at_idx" ON "report_exports"("store_id", "created_at");

-- CreateIndex
CREATE INDEX "report_exports_status_expires_at_idx" ON "report_exports"("status", "expires_at");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_order_items" ADD CONSTRAINT "store_order_items_store_order_id_store_id_fkey" FOREIGN KEY ("store_order_id", "store_id") REFERENCES "store_orders"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_store_order_id_store_id_fkey" FOREIGN KEY ("store_order_id", "store_id") REFERENCES "store_orders"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demand_events" ADD CONSTRAINT "demand_events_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_daily_metrics" ADD CONSTRAINT "store_daily_metrics_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_daily_metrics" ADD CONSTRAINT "product_daily_metrics_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_exports" ADD CONSTRAINT "report_exports_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---- Indexes for reports -------------------------------------------------------------------------
-- Rollups are rebuilt from these by day range, and the dashboard counts distinct customers from
-- the first one. Each carries the columns its query needs, so the scans never touch the table.

CREATE INDEX store_orders_sales_idx ON "store_orders" (store_id, data_source, paid_at)
  INCLUDE (customer_id, subtotal_minor, status) WHERE paid_at IS NOT NULL;
CREATE INDEX store_orders_customer_idx ON "store_orders" (store_id, data_source, customer_id, paid_at)
  WHERE paid_at IS NOT NULL;
-- Titles of products that have since been deleted come from what was sold.
CREATE INDEX store_order_items_product_idx ON "store_order_items" (store_id, product_id);
CREATE INDEX refunds_report_idx ON "refunds" (store_id, data_source, refunded_at) INCLUDE (amount_minor);
CREATE INDEX demand_events_report_idx ON "demand_events" (store_id, data_source, occurred_at)
  INCLUDE (product_id, kind);

-- ---- Integrity -----------------------------------------------------------------------------------

ALTER TABLE "orders" ADD CONSTRAINT orders_total_check CHECK (total_minor >= 0);
ALTER TABLE "payments" ADD CONSTRAINT payments_amount_check CHECK (amount_minor >= 0);
ALTER TABLE "payments" ADD CONSTRAINT payments_paid_check
  CHECK ((status = 'SUCCEEDED') = (paid_at IS NOT NULL));

ALTER TABLE "store_orders" ADD CONSTRAINT store_orders_amounts_check CHECK (
  subtotal_minor >= 0 AND commission_minor >= 0 AND commission_bps BETWEEN 0 AND 10000
);
-- A sale has a payment time; an order not yet paid, or cancelled before payment, has none.
ALTER TABLE "store_orders" ADD CONSTRAINT store_orders_paid_check CHECK (
  (status IN ('PENDING', 'CANCELLED')) = (paid_at IS NULL)
);

ALTER TABLE "store_order_items" ADD CONSTRAINT store_order_items_amounts_check CHECK (
  quantity > 0 AND unit_price_minor >= 0 AND line_total_minor = unit_price_minor * quantity
);

ALTER TABLE "refunds" ADD CONSTRAINT refunds_amount_check CHECK (amount_minor > 0);

ALTER TABLE "report_exports" ADD CONSTRAINT report_exports_ready_check CHECK (
  status <> 'READY' OR (storage_key IS NOT NULL AND expires_at IS NOT NULL AND completed_at IS NOT NULL)
);
ALTER TABLE "report_exports" ADD CONSTRAINT report_exports_range_check CHECK (range_from <= range_to);
ALTER TABLE "report_exports" ADD CONSTRAINT report_exports_locale_check CHECK (locale IN ('en', 'ur'));

-- A refund belongs to a paid sub-order of the same kind of data, and refunds never add up to more
-- than was paid. The sub-order row is locked so two refunds at once are both counted.
CREATE FUNCTION app_check_refund() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent record;
  already bigint;
BEGIN
  SELECT status, data_source, subtotal_minor, paid_at INTO parent
    FROM store_orders WHERE id = NEW.store_order_id AND store_id = NEW.store_id FOR UPDATE;
  IF parent.paid_at IS NULL THEN
    RAISE EXCEPTION 'only a paid order can be refunded' USING ERRCODE = 'check_violation';
  END IF;
  IF parent.data_source <> NEW.data_source THEN
    RAISE EXCEPTION 'a refund has the data source of its order' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.refunded_at < parent.paid_at THEN
    RAISE EXCEPTION 'a refund cannot come before the payment' USING ERRCODE = 'check_violation';
  END IF;
  SELECT COALESCE(SUM(amount_minor), 0) INTO already
    FROM refunds WHERE store_order_id = NEW.store_order_id AND id <> NEW.id;
  IF already + NEW.amount_minor > parent.subtotal_minor THEN
    RAISE EXCEPTION 'refunds cannot exceed the amount paid' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER refunds_check
  BEFORE INSERT OR UPDATE ON "refunds"
  FOR EACH ROW EXECUTE FUNCTION app_check_refund();

-- ---- Row-level security --------------------------------------------------------------------------

-- Buyers, whole orders and payments can span stores, so no store reads them. Checkout and the
-- demo seed write them through the audited platform path.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customers', 'orders', 'payments'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (app_platform_access()) WITH CHECK (app_platform_access())',
      t || '_platform', t);
    EXECUTE format('REVOKE TRUNCATE ON %I FROM zewar_app', t);
  END LOOP;
END $$;

-- A store reads its own sales, demand and daily totals. Nobody in a store writes them: sales come
-- from checkout, demand from public pages, and totals from the rebuild, all on the platform path.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'store_orders', 'store_order_items', 'refunds', 'demand_events',
    'store_daily_metrics', 'product_daily_metrics'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR SELECT USING (store_id = app_current_store_id() OR app_platform_access())',
      t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR INSERT WITH CHECK (app_platform_access())', t || '_insert', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR UPDATE USING (app_platform_access()) WITH CHECK (app_platform_access())',
      t || '_update', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR DELETE USING (app_platform_access())', t || '_delete', t);
    EXECUTE format('REVOKE TRUNCATE ON %I FROM zewar_app', t);
  END LOOP;
END $$;

-- Exports belong to the store that asked. The expiry job, on the platform path, marks old ones.
ALTER TABLE "report_exports" ENABLE ROW LEVEL SECURITY;
CREATE POLICY report_exports_select ON "report_exports" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY report_exports_insert ON "report_exports" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
CREATE POLICY report_exports_update ON "report_exports" FOR UPDATE
  USING (store_id = app_current_store_id() OR app_platform_access())
  WITH CHECK (store_id = app_current_store_id() OR app_platform_access());
REVOKE DELETE, TRUNCATE ON "report_exports" FROM zewar_app;
