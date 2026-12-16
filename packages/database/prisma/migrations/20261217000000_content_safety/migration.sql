-- Illegal-content safety (idempotent)
ALTER TABLE "Track" ADD COLUMN IF NOT EXISTS "contentSha256" TEXT;
CREATE INDEX IF NOT EXISTS "Track_contentSha256_idx" ON "Track"("contentSha256");
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "safetyHold" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "SafetyIncident" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "userId" TEXT NOT NULL,
  "trackId" TEXT,
  "sha256" TEXT NOT NULL,
  "originalName" TEXT,
  "mimeType" TEXT,
  "sizeBytes" INTEGER,
  "quarantined" BOOLEAN NOT NULL DEFAULT false,
  "reportRef" TEXT,
  "note" TEXT,
  "resolvedBy" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "appealText" TEXT,
  "appealAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SafetyIncident_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SafetyIncident_status_createdAt_idx" ON "SafetyIncident"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "SafetyIncident_userId_idx" ON "SafetyIncident"("userId");
CREATE INDEX IF NOT EXISTS "SafetyIncident_sha256_idx" ON "SafetyIncident"("sha256");
ALTER TABLE "SafetyIncident" ADD COLUMN IF NOT EXISTS "appealText" TEXT;
ALTER TABLE "SafetyIncident" ADD COLUMN IF NOT EXISTS "appealAt" TIMESTAMP(3);
