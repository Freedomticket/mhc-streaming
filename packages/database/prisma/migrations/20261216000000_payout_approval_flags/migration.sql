-- Payout approval step and large-sale flags (idempotent)
ALTER TABLE "Payout" ADD COLUMN IF NOT EXISTS "proposedBy" TEXT;
ALTER TABLE "Payout" ADD COLUMN IF NOT EXISTS "approvedBy" TEXT;
ALTER TABLE "Payout" ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3);
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "flagged" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SyncLicense" ADD COLUMN IF NOT EXISTS "flagged" BOOLEAN NOT NULL DEFAULT false;
