-- Creator payouts via Stripe Connect (idempotent)
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "payoutId" TEXT;
ALTER TABLE "SyncLicense" ADD COLUMN IF NOT EXISTS "payoutId" TEXT;
CREATE INDEX IF NOT EXISTS "Purchase_payoutId_idx" ON "Purchase"("payoutId");
CREATE INDEX IF NOT EXISTS "SyncLicense_payoutId_idx" ON "SyncLicense"("payoutId");

CREATE TABLE IF NOT EXISTS "PayoutAccount" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "stripeAccountId" TEXT NOT NULL,
  "detailsSubmitted" BOOLEAN NOT NULL DEFAULT false,
  "chargesEnabled" BOOLEAN NOT NULL DEFAULT false,
  "payoutsEnabled" BOOLEAN NOT NULL DEFAULT false,
  "country" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PayoutAccount_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PayoutAccount_userId_key" ON "PayoutAccount"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "PayoutAccount_stripeAccountId_key" ON "PayoutAccount"("stripeAccountId");

CREATE TABLE IF NOT EXISTS "Payout" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'usd',
  "status" TEXT NOT NULL DEFAULT 'pending',
  "stripeTransferId" TEXT,
  "failureReason" TEXT,
  "itemCount" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "paidAt" TIMESTAMP(3),
  CONSTRAINT "Payout_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Payout_stripeTransferId_key" ON "Payout"("stripeTransferId");
CREATE INDEX IF NOT EXISTS "Payout_userId_status_idx" ON "Payout"("userId", "status");

CREATE TABLE IF NOT EXISTS "AuditEvent" (
  "id" TEXT NOT NULL,
  "actorId" TEXT,
  "action" TEXT NOT NULL,
  "subjectType" TEXT,
  "subjectId" TEXT,
  "meta" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AuditEvent_action_createdAt_idx" ON "AuditEvent"("action", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditEvent_subjectType_subjectId_idx" ON "AuditEvent"("subjectType", "subjectId");
