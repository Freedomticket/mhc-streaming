-- Artist profile ownership (who may act for ISM, NO FM, Bezalel...). Additive + idempotent.
ALTER TABLE "Artist" ADD COLUMN IF NOT EXISTS "ownerUserId" TEXT;
CREATE INDEX IF NOT EXISTS "Artist_ownerUserId_idx" ON "Artist"("ownerUserId");
