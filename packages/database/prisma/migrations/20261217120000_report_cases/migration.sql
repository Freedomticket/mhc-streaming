-- Report cases and entries (idempotent)
CREATE TABLE IF NOT EXISTS "ReportCase" (
  "id" TEXT NOT NULL,
  "trackId" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "openKey" TEXT,
  "status" TEXT NOT NULL DEFAULT 'open',
  "urgent" BOOLEAN NOT NULL DEFAULT false,
  "ruleCode" TEXT,
  "decisionNote" TEXT,
  "decidedBy" TEXT,
  "decidedAt" TIMESTAMP(3),
  "trackStatusBefore" TEXT,
  "appealText" TEXT,
  "appealAt" TIMESTAMP(3),
  "appealDecision" TEXT,
  "appealNote" TEXT,
  "appealDecidedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReportCase_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ReportCase_openKey_key" ON "ReportCase"("openKey");
CREATE INDEX IF NOT EXISTS "ReportCase_status_createdAt_idx" ON "ReportCase"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "ReportCase_creatorId_idx" ON "ReportCase"("creatorId");

CREATE TABLE IF NOT EXISTS "ReportEntry" (
  "id" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "reporterId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "detail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReportEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ReportEntry_caseId_reporterId_key" ON "ReportEntry"("caseId", "reporterId");
CREATE INDEX IF NOT EXISTS "ReportEntry_reporterId_idx" ON "ReportEntry"("reporterId");
