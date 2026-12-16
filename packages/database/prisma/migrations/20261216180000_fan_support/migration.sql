-- Fan support: tips and artist subscriptions (idempotent)
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'sale';
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "stripeInvoiceId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Purchase_stripeInvoiceId_key" ON "Purchase"("stripeInvoiceId");

CREATE TABLE IF NOT EXISTS "FanSubscription" (
  "id" TEXT NOT NULL,
  "fanId" TEXT NOT NULL,
  "artistId" TEXT NOT NULL,
  "tierCents" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "stripeSubscriptionId" TEXT NOT NULL,
  "currentPeriodEnd" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FanSubscription_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "FanSubscription_stripeSubscriptionId_key" ON "FanSubscription"("stripeSubscriptionId");
CREATE INDEX IF NOT EXISTS "FanSubscription_fanId_status_idx" ON "FanSubscription"("fanId", "status");
CREATE INDEX IF NOT EXISTS "FanSubscription_artistId_status_idx" ON "FanSubscription"("artistId", "status");
