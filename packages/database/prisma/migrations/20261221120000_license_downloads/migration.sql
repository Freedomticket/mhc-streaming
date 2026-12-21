-- Production-house licensed downloads: one row per house, track and month.
CREATE TABLE "LicenseDownload" (
    "id" TEXT NOT NULL,
    "houseUserId" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "artistUserId" TEXT NOT NULL,
    "month" TIMESTAMP(3) NOT NULL,
    "downloadCount" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LicenseDownload_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LicenseDownload_houseUserId_trackId_month_key" ON "LicenseDownload"("houseUserId", "trackId", "month");
CREATE INDEX "LicenseDownload_month_artistUserId_idx" ON "LicenseDownload"("month", "artistUserId");
CREATE INDEX "LicenseDownload_houseUserId_createdAt_idx" ON "LicenseDownload"("houseUserId", "createdAt");
