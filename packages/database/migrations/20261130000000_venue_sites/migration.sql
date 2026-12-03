CREATE TABLE "VenueSite" (
  "branchId" UUID NOT NULL,
  "displayName" TEXT,
  "accent" TEXT NOT NULL DEFAULT '#652855',
  "playStoreUrl" TEXT,
  "indusStoreUrl" TEXT,
  "requestedHost" TEXT,
  "dnsToken" TEXT,
  "activeHost" TEXT,
  "verifiedAt" TIMESTAMP(3),
  CONSTRAINT "VenueSite_pkey" PRIMARY KEY ("branchId"),
  CONSTRAINT "VenueSite_branchId_fkey" FOREIGN KEY ("branchId")
    REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "VenueSite_activeHost_key" ON "VenueSite"("activeHost");
ALTER TABLE "AuthSession" ADD COLUMN "storefrontHost" TEXT;
