-- CreateEnum
CREATE TYPE "ThreadKind" AS ENUM ('CHAT', 'SUMMARY');

-- CreateEnum
CREATE TYPE "MessageRole" AS ENUM ('USER', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('PENDING', 'DONE', 'FAILED', 'REFUSED');

-- CreateEnum
CREATE TYPE "GenerationStatus" AS ENUM ('PENDING', 'READY', 'ACCEPTED', 'REJECTED', 'FAILED');

-- CreateTable
CREATE TABLE "assistant_threads" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "kind" "ThreadKind" NOT NULL DEFAULT 'CHAT',
    "title" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_threads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_messages" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "thread_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "role" "MessageRole" NOT NULL,
    "status" "MessageStatus" NOT NULL DEFAULT 'DONE',
    "text" TEXT,
    "facts" JSONB NOT NULL DEFAULT '[]',
    "verified" BOOLEAN,
    "trace" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "assistant_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_generations" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "requested_by" UUID NOT NULL,
    "fields" TEXT[],
    "note" TEXT,
    "status" "GenerationStatus" NOT NULL DEFAULT 'PENDING',
    "suggestion" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(6),
    "decided_by" UUID,

    CONSTRAINT "ai_generations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_usage" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "store_id" UUID NOT NULL,
    "feature" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL,
    "output_tokens" INTEGER NOT NULL,
    "cache_read_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_write_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_micros" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "assistant_threads_store_id_created_by_updated_at_idx" ON "assistant_threads"("store_id", "created_by", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "assistant_threads_id_store_id_key" ON "assistant_threads"("id", "store_id");

-- CreateIndex
CREATE INDEX "assistant_messages_thread_id_created_at_idx" ON "assistant_messages"("thread_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_generations_store_id_product_id_created_at_idx" ON "ai_generations"("store_id", "product_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_usage_store_id_created_at_idx" ON "ai_usage"("store_id", "created_at");

-- AddForeignKey
ALTER TABLE "assistant_threads" ADD CONSTRAINT "assistant_threads_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_messages" ADD CONSTRAINT "assistant_messages_thread_id_store_id_fkey" FOREIGN KEY ("thread_id", "store_id") REFERENCES "assistant_threads"("id", "store_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_generations" ADD CONSTRAINT "ai_generations_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Today's questions per store, for the daily limit.
CREATE INDEX "assistant_messages_store_id_created_at_idx" ON "assistant_messages"("store_id", "created_at");

-- ---- Integrity -----------------------------------------------------------------------------------

ALTER TABLE "assistant_threads" ADD CONSTRAINT assistant_threads_title_check
  CHECK (char_length(title) BETWEEN 1 AND 120);
-- A question is always finished; an answer is finished exactly when it has a completion time.
ALTER TABLE "assistant_messages" ADD CONSTRAINT assistant_messages_state_check CHECK (
  (role = 'USER' AND status = 'DONE' AND verified IS NULL)
  OR (role = 'ASSISTANT' AND (status = 'PENDING') = (completed_at IS NULL))
);
ALTER TABLE "ai_generations" ADD CONSTRAINT ai_generations_fields_check
  CHECK (cardinality(fields) BETWEEN 1 AND 5);
ALTER TABLE "ai_generations" ADD CONSTRAINT ai_generations_decision_check CHECK (
  (status IN ('ACCEPTED', 'REJECTED')) = (decided_at IS NOT NULL AND decided_by IS NOT NULL)
);
ALTER TABLE "ai_usage" ADD CONSTRAINT ai_usage_amounts_check CHECK (
  input_tokens >= 0 AND output_tokens >= 0 AND cache_read_tokens >= 0
  AND cache_write_tokens >= 0 AND cost_micros >= 0
);

-- A suggestion belongs to a product of the same store.
ALTER TABLE "ai_generations" ADD CONSTRAINT ai_generations_product_fkey
  FOREIGN KEY (product_id, store_id) REFERENCES "products"(id, store_id) ON DELETE CASCADE;

-- ---- Row-level security --------------------------------------------------------------------------
-- A store reads and writes only its own conversations, drafts and usage. The worker acts for the
-- store, in its scope, so the assistant can never reach another store's rows.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['assistant_threads', 'assistant_messages', 'ai_generations'] LOOP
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

-- Usage is a record of what was spent: added to, never changed or removed by the application.
ALTER TABLE "ai_usage" ENABLE ROW LEVEL SECURITY;
CREATE POLICY ai_usage_select ON "ai_usage" FOR SELECT
  USING (store_id = app_current_store_id() OR app_platform_access());
CREATE POLICY ai_usage_insert ON "ai_usage" FOR INSERT
  WITH CHECK (store_id = app_current_store_id());
REVOKE UPDATE, DELETE, TRUNCATE ON "ai_usage" FROM zewar_app;
