-- Upload quota: person-level limits. Additive + idempotent.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "personKey" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "personGroup" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "monthlyUploadOverride" INTEGER;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "dailyUploadOverride" INTEGER;

-- Backfill the canonical email key (must match personKeyFromEmail in @mhc/common):
-- lower-case, strip "+tag", drop dots in the local part. Only fills rows that have none.
UPDATE "User"
SET "personKey" = replace(split_part(split_part(lower(email), '@', 1), '+', 1), '.', '')
                  || '@' || split_part(lower(email), '@', 2)
WHERE "personKey" IS NULL;

CREATE INDEX IF NOT EXISTS "User_personKey_idx" ON "User"("personKey");
CREATE INDEX IF NOT EXISTS "User_personGroup_idx" ON "User"("personGroup");
CREATE INDEX IF NOT EXISTS "Track_warrantyIpHash_createdAt_idx" ON "Track"("warrantyIpHash", "createdAt");
