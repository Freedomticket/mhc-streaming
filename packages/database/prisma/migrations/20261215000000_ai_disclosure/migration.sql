-- Artist AI checklist per track (additive, idempotent)
ALTER TABLE "Track" ADD COLUMN IF NOT EXISTS "aiDisclosure" JSONB;
