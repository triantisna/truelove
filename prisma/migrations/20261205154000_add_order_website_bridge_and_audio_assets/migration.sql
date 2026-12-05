-- Add desired_slug and unique constraint on orders.website_id
ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "desired_slug" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "orders_website_id_key" ON "orders"("website_id");

-- Create audio_assets table for public library + SHA-256 upload deduplication
CREATE TABLE IF NOT EXISTS "audio_assets" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "artist" TEXT,
    "sha256_hash" TEXT NOT NULL,
    "public_id" TEXT NOT NULL,
    "secure_url" TEXT NOT NULL,
    "is_public_library" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audio_assets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "audio_assets_sha256_hash_key" ON "audio_assets"("sha256_hash");
CREATE INDEX IF NOT EXISTS "audio_assets_is_public_library_created_at_idx" ON "audio_assets"("is_public_library", "created_at");
