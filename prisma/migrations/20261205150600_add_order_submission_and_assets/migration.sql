-- Add self-service submission & package quota columns to orders
ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "submission_token" TEXT,
  ADD COLUMN IF NOT EXISTS "package_tier" TEXT NOT NULL DEFAULT 'template-basic',
  ADD COLUMN IF NOT EXISTS "submission_data" JSONB,
  ADD COLUMN IF NOT EXISTS "max_photos" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "allow_custom_audio" BOOLEAN NOT NULL DEFAULT false;

-- Backfill unique submission tokens for any pre-existing orders
UPDATE "orders"
SET "submission_token" = substr(md5(random()::text || "id" || clock_timestamp()::text), 1, 24)
WHERE "submission_token" IS NULL;

-- Enforce NOT NULL, default token generator, default status, and unique constraint
ALTER TABLE "orders"
  ALTER COLUMN "submission_token" SET DEFAULT substr(md5(random()::text || clock_timestamp()::text), 1, 24),
  ALTER COLUMN "submission_token" SET NOT NULL,
  ALTER COLUMN "order_status" SET DEFAULT 'PENDING_PAYMENT';

CREATE UNIQUE INDEX IF NOT EXISTS "orders_submission_token_key" ON "orders"("submission_token");

-- Create order_assets table for signed upload quota & cleanup tracking
CREATE TABLE IF NOT EXISTS "order_assets" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "slot_key" TEXT NOT NULL,
    "public_id" TEXT NOT NULL,
    "secure_url" TEXT NOT NULL,
    "resource_type" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_assets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "order_assets_public_id_key" ON "order_assets"("public_id");
CREATE INDEX IF NOT EXISTS "order_assets_order_id_slot_key_idx" ON "order_assets"("order_id", "slot_key");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'order_assets_order_id_fkey'
  ) THEN
    ALTER TABLE "order_assets"
      ADD CONSTRAINT "order_assets_order_id_fkey"
      FOREIGN KEY ("order_id") REFERENCES "orders"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
