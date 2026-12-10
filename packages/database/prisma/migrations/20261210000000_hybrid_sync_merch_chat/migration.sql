-- ============================================================
-- Migration: hybrid_sync_merch_chat
-- Date: 2026-12-10
-- Safe: additive only — no DROP, no data loss. Idempotent.
--
--   1. ChatMessage table (was added to schema without a migration)
--   2. Track: proStatus / aiStatus / syncLicensing / AI tool + warranty fields
--   3. ProductionHouseAccount
--   4. SyncLicense
--   5. MerchItem
--   6. Artist: private-by-default spotlight controls
-- ============================================================

-- ── 1. ChatMessage ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "ChatMessage" (
  "id"        TEXT NOT NULL,
  "streamId"  TEXT NOT NULL,
  "userId"    TEXT NOT NULL,
  "username"  TEXT NOT NULL,
  "message"   TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ChatMessage_streamId_idx"  ON "ChatMessage"("streamId");
CREATE INDEX IF NOT EXISTS "ChatMessage_createdAt_idx" ON "ChatMessage"("createdAt");
DO $$ BEGIN
  ALTER TABLE "ChatMessage"
    ADD CONSTRAINT "ChatMessage_streamId_fkey"
    FOREIGN KEY ("streamId") REFERENCES "Stream"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 2. Track: hybrid rights fields ───────────────────────────────────────────
ALTER TABLE "Track"
  ADD COLUMN IF NOT EXISTS "proStatus"          TEXT    NOT NULL DEFAULT 'unregistered',
  ADD COLUMN IF NOT EXISTS "aiStatus"           TEXT    NOT NULL DEFAULT 'human',
  ADD COLUMN IF NOT EXISTS "syncLicensing"      BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "aiToolName"         TEXT,
  ADD COLUMN IF NOT EXISTS "aiToolLicense"      TEXT,
  ADD COLUMN IF NOT EXISTS "nonProWarrantyAt"   TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "aiRightsWarrantyAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "warrantyVersion"    TEXT,
  ADD COLUMN IF NOT EXISTS "warrantyIpHash"     TEXT;

CREATE INDEX IF NOT EXISTS "Track_aiStatus_idx"      ON "Track"("aiStatus");
CREATE INDEX IF NOT EXISTS "Track_syncLicensing_idx" ON "Track"("syncLicensing");
CREATE INDEX IF NOT EXISTS "Track_proStatus_idx"     ON "Track"("proStatus");

-- Fully-AI tracks can never be sync-licensed (enforced here and in the API).
DO $$ BEGIN
  ALTER TABLE "Track"
    ADD CONSTRAINT "Track_ai_generated_no_sync_chk"
    CHECK (NOT ("aiStatus" = 'ai_generated' AND "syncLicensing" = true));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 3. ProductionHouseAccount ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "ProductionHouseAccount" (
  "id"                   TEXT NOT NULL,
  "userId"               TEXT NOT NULL,
  "companyName"          TEXT NOT NULL,
  "tier"                 TEXT NOT NULL,
  "status"               TEXT NOT NULL DEFAULT 'pending',
  "stripeCustomerId"     TEXT,
  "stripeSubscriptionId" TEXT,
  "currentPeriodStart"   TIMESTAMP(3),
  "currentPeriodEnd"     TIMESTAMP(3),
  "createdAt"            TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"            TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductionHouseAccount_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ProductionHouseAccount_userId_key"               ON "ProductionHouseAccount"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "ProductionHouseAccount_stripeCustomerId_key"     ON "ProductionHouseAccount"("stripeCustomerId");
CREATE UNIQUE INDEX IF NOT EXISTS "ProductionHouseAccount_stripeSubscriptionId_key" ON "ProductionHouseAccount"("stripeSubscriptionId");
CREATE INDEX IF NOT EXISTS "ProductionHouseAccount_status_idx" ON "ProductionHouseAccount"("status");
CREATE INDEX IF NOT EXISTS "ProductionHouseAccount_tier_idx"   ON "ProductionHouseAccount"("tier");

-- ── 4. SyncLicense ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "SyncLicense" (
  "id"                 TEXT NOT NULL,
  "certificateNumber"  TEXT NOT NULL,
  "trackId"            TEXT NOT NULL,
  "buyerId"            TEXT NOT NULL,
  "buyerCompany"       TEXT NOT NULL,
  "projectTitle"       TEXT NOT NULL,
  "scope"              TEXT NOT NULL,
  "territory"          TEXT NOT NULL DEFAULT 'worldwide',
  "term"               TEXT NOT NULL DEFAULT 'perpetual',
  "amountCents"        INTEGER NOT NULL,
  "creatorShareCents"  INTEGER NOT NULL,
  "platformShareCents" INTEGER NOT NULL,
  "isrcAtSale"         TEXT,
  "proStatusAtSale"    TEXT NOT NULL,
  "aiStatusAtSale"     TEXT NOT NULL,
  "status"             TEXT NOT NULL DEFAULT 'pending',
  "stripeSessionId"    TEXT,
  "paidAt"             TIMESTAMP(3),
  "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"          TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SyncLicense_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SyncLicense_certificateNumber_key" ON "SyncLicense"("certificateNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "SyncLicense_stripeSessionId_key"   ON "SyncLicense"("stripeSessionId");
CREATE INDEX IF NOT EXISTS "SyncLicense_trackId_idx" ON "SyncLicense"("trackId");
CREATE INDEX IF NOT EXISTS "SyncLicense_buyerId_idx" ON "SyncLicense"("buyerId");
CREATE INDEX IF NOT EXISTS "SyncLicense_status_idx"  ON "SyncLicense"("status");
DO $$ BEGIN
  ALTER TABLE "SyncLicense"
    ADD CONSTRAINT "SyncLicense_trackId_fkey"
    FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 5. MerchItem ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "MerchItem" (
  "id"          TEXT NOT NULL,
  "userId"      TEXT NOT NULL,
  "title"       TEXT NOT NULL,
  "description" TEXT,
  "kind"        TEXT NOT NULL,
  "priceCents"  INTEGER,
  "imageUrl"    TEXT,
  "externalUrl" TEXT NOT NULL,
  "active"      BOOLEAN NOT NULL DEFAULT true,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MerchItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "MerchItem_userId_idx" ON "MerchItem"("userId");
CREATE INDEX IF NOT EXISTS "MerchItem_active_idx" ON "MerchItem"("active");
CREATE INDEX IF NOT EXISTS "MerchItem_kind_idx"   ON "MerchItem"("kind");

-- ── 6. Artist: private-by-default front-page spotlight ───────────────────────
ALTER TABLE "Artist"
  ADD COLUMN IF NOT EXISTS "isPublic"      BOOLEAN          NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "spotlightMode" TEXT             NOT NULL DEFAULT 'off',
  ADD COLUMN IF NOT EXISTS "autoMinPlays"  INTEGER          NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS "autoMinGrowth" DOUBLE PRECISION NOT NULL DEFAULT 20;
CREATE INDEX IF NOT EXISTS "Artist_isPublic_idx"      ON "Artist"("isPublic");
CREATE INDEX IF NOT EXISTS "Artist_spotlightMode_idx" ON "Artist"("spotlightMode");
