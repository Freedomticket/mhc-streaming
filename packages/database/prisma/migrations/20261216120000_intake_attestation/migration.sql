-- Creator application: which tools were used, and when the creator confirmed rights (idempotent)
ALTER TABLE "ArtistIntake" ADD COLUMN IF NOT EXISTS "toolUsed" TEXT;
ALTER TABLE "ArtistIntake" ADD COLUMN IF NOT EXISTS "rightsAttestedAt" TIMESTAMP(3);
