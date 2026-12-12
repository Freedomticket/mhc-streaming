-- Intake anti-farm triage. Additive + idempotent.
ALTER TABLE "ArtistIntake" ADD COLUMN IF NOT EXISTS "payoutEmail" TEXT;
ALTER TABLE "ArtistIntake" ADD COLUMN IF NOT EXISTS "payoutKey" TEXT;
ALTER TABLE "ArtistIntake" ADD COLUMN IF NOT EXISTS "ipHash" TEXT;
ALTER TABLE "ArtistIntake" ADD COLUMN IF NOT EXISTS "nameKey" TEXT;
ALTER TABLE "ArtistIntake" ADD COLUMN IF NOT EXISTS "sampleKey" TEXT;
ALTER TABLE "ArtistIntake" ADD COLUMN IF NOT EXISTS "linkKeys" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ArtistIntake" ADD COLUMN IF NOT EXISTS "textHash" TEXT;
ALTER TABLE "ArtistIntake" ADD COLUMN IF NOT EXISTS "riskScore" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ArtistIntake" ADD COLUMN IF NOT EXISTS "riskFlags" TEXT;
ALTER TABLE "ArtistIntake" ADD COLUMN IF NOT EXISTS "autoDecided" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "ArtistIntake_payoutKey_idx" ON "ArtistIntake"("payoutKey");
CREATE INDEX IF NOT EXISTS "ArtistIntake_ipHash_createdAt_idx" ON "ArtistIntake"("ipHash", "createdAt");
CREATE INDEX IF NOT EXISTS "ArtistIntake_nameKey_idx" ON "ArtistIntake"("nameKey");
CREATE INDEX IF NOT EXISTS "ArtistIntake_sampleKey_idx" ON "ArtistIntake"("sampleKey");
CREATE INDEX IF NOT EXISTS "ArtistIntake_textHash_idx" ON "ArtistIntake"("textHash");
