-- Direct sales: track price, albums, purchases (idempotent)
ALTER TABLE "Track" ADD COLUMN IF NOT EXISTS "priceCents" INTEGER;

CREATE TABLE IF NOT EXISTS "Album" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "coverUrl" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "priceCents" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Album_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "Album_userId_idx" ON "Album"("userId");
CREATE INDEX IF NOT EXISTS "Album_status_createdAt_idx" ON "Album"("status", "createdAt");

CREATE TABLE IF NOT EXISTS "AlbumTrack" (
  "albumId" TEXT NOT NULL,
  "trackId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  CONSTRAINT "AlbumTrack_pkey" PRIMARY KEY ("albumId", "trackId")
);
CREATE INDEX IF NOT EXISTS "AlbumTrack_trackId_idx" ON "AlbumTrack"("trackId");
DO $$ BEGIN
  ALTER TABLE "AlbumTrack" ADD CONSTRAINT "AlbumTrack_albumId_fkey" FOREIGN KEY ("albumId") REFERENCES "Album"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "Purchase" (
  "id" TEXT NOT NULL,
  "buyerId" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "trackId" TEXT,
  "albumId" TEXT,
  "amountCents" INTEGER NOT NULL,
  "creatorShareCents" INTEGER NOT NULL,
  "platformShareCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'usd',
  "status" TEXT NOT NULL DEFAULT 'pending',
  "stripeSessionId" TEXT,
  "stripePaymentIntent" TEXT,
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Purchase_stripeSessionId_key" ON "Purchase"("stripeSessionId");
CREATE INDEX IF NOT EXISTS "Purchase_buyerId_status_idx" ON "Purchase"("buyerId", "status");
CREATE INDEX IF NOT EXISTS "Purchase_creatorId_status_idx" ON "Purchase"("creatorId", "status");
CREATE INDEX IF NOT EXISTS "Purchase_trackId_idx" ON "Purchase"("trackId");
CREATE INDEX IF NOT EXISTS "Purchase_albumId_idx" ON "Purchase"("albumId");
CREATE INDEX IF NOT EXISTS "Purchase_stripePaymentIntent_idx" ON "Purchase"("stripePaymentIntent");
