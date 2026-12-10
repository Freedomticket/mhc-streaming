-- Enterprise / national TV sync quote requests. Additive + idempotent.
CREATE TABLE IF NOT EXISTS "SyncQuote" (
  "id"           TEXT NOT NULL,
  "userId"       TEXT NOT NULL,
  "company"      TEXT NOT NULL,
  "projectTitle" TEXT NOT NULL,
  "details"      TEXT NOT NULL,
  "trackId"      TEXT,
  "status"       TEXT NOT NULL DEFAULT 'new',
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"    TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SyncQuote_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SyncQuote_userId_idx" ON "SyncQuote"("userId");
CREATE INDEX IF NOT EXISTS "SyncQuote_status_idx" ON "SyncQuote"("status");
