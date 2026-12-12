-- Curated artist intake. Additive + idempotent.

CREATE TABLE IF NOT EXISTS "ArtistIntake" (
  "id"             TEXT NOT NULL,
  "userId"         TEXT NOT NULL,
  "artistName"     TEXT NOT NULL,
  "whatYouMake"    TEXT NOT NULL,
  "genre"          TEXT NOT NULL,
  "creationMethod" TEXT NOT NULL,
  "links"          TEXT,
  "sampleUrl"      TEXT,
  "proRegistered"  BOOLEAN NOT NULL DEFAULT false,
  "wantsSync"      BOOLEAN NOT NULL DEFAULT false,
  "status"         TEXT NOT NULL DEFAULT 'pending',
  "reviewNote"     TEXT,
  "reviewedAt"     TIMESTAMP(3),
  "reviewedBy"     TEXT,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ArtistIntake_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ArtistIntake_userId_key" ON "ArtistIntake"("userId");
CREATE INDEX IF NOT EXISTS "ArtistIntake_status_idx"    ON "ArtistIntake"("status");
CREATE INDEX IF NOT EXISTS "ArtistIntake_createdAt_idx" ON "ArtistIntake"("createdAt");

-- User.uploadApproved: add it once, and grandfather every account that exists at that moment.
-- Guarded so re-running never re-approves accounts created later.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'User' AND column_name = 'uploadApproved'
  ) THEN
    ALTER TABLE "User" ADD COLUMN "uploadApproved" BOOLEAN NOT NULL DEFAULT false;
    UPDATE "User" SET "uploadApproved" = true;
  END IF;
END $$;
