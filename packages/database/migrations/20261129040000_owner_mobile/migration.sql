-- AlterTable
ALTER TABLE "User" ADD COLUMN     "managedBranchId" UUID,
ADD COLUMN     "managedOwner" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "username" TEXT;

-- AlterTable
ALTER TABLE "Branch" ADD COLUMN     "commissionBps" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "prepMinutes" INTEGER NOT NULL DEFAULT 15;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "commissionBps" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "prepMinutes" INTEGER NOT NULL DEFAULT 15,
ADD COLUMN     "preparingAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "prepMinutes" INTEGER NOT NULL DEFAULT 15;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "platformFee" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "VenueGuestAccess" (
    "branchId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "wifiName" TEXT NOT NULL,
    "wifiPassword" TEXT NOT NULL,
    "wifiSecurity" TEXT NOT NULL,
    "helpPhone" TEXT NOT NULL,

    CONSTRAINT "VenueGuestAccess_pkey" PRIMARY KEY ("branchId")
);

-- CreateTable
CREATE TABLE "VenueApplication" (
    "branchId" UUID NOT NULL,
    "legalName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "website" TEXT,
    "amenities" TEXT[],
    "roomCount" INTEGER,
    "checkIn" TEXT,
    "checkOut" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "reviewNote" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VenueApplication_pkey" PRIMARY KEY ("branchId")
);

-- CreateTable
CREATE TABLE "VerificationDocument" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "scope" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffAttendance" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "clockIn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clockOut" TIMESTAMPTZ(3),

    CONSTRAINT "StaffAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryCaptain" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "vehicle" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',

    CONSTRAINT "DeliveryCaptain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryJob" (
    "orderId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "captainId" UUID NOT NULL,
    "fee" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ASSIGNED',
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),

    CONSTRAINT "DeliveryJob_pkey" PRIMARY KEY ("orderId")
);

-- CreateTable
CREATE TABLE "WebhookState" (
    "key" TEXT NOT NULL,
    "cursor" BIGINT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "nextAt" TIMESTAMP(3),
    "leaseUntil" TIMESTAMP(3),
    "leaseToken" TEXT,
    "lastSuccess" TIMESTAMP(3),

    CONSTRAINT "WebhookState_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "RestaurantHours" (
    "branchId" UUID NOT NULL,
    "weekly" JSONB NOT NULL,
    "enforceFifo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "RestaurantHours_pkey" PRIMARY KEY ("branchId")
);

-- CreateIndex
CREATE UNIQUE INDEX "VenueGuestAccess_code_key" ON "VenueGuestAccess"("code");

-- CreateIndex
CREATE INDEX "VenueApplication_status_updatedAt_idx" ON "VenueApplication"("status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "VerificationDocument_branchId_scope_kind_key" ON "VerificationDocument"("branchId", "scope", "kind");

-- CreateIndex
CREATE INDEX "StaffAttendance_branchId_clockIn_idx" ON "StaffAttendance"("branchId", "clockIn");

-- CreateIndex
CREATE INDEX "StaffAttendance_userId_clockIn_idx" ON "StaffAttendance"("userId", "clockIn");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryCaptain_branchId_userId_key" ON "DeliveryCaptain"("branchId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryCaptain_id_branchId_key" ON "DeliveryCaptain"("id", "branchId");

-- CreateIndex
CREATE INDEX "DeliveryJob_captainId_status_idx" ON "DeliveryJob"("captainId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryJob_orderId_branchId_key" ON "DeliveryJob"("orderId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_managedBranchId_fkey" FOREIGN KEY ("managedBranchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VenueGuestAccess" ADD CONSTRAINT "VenueGuestAccess_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VenueApplication" ADD CONSTRAINT "VenueApplication_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationDocument" ADD CONSTRAINT "VerificationDocument_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAttendance" ADD CONSTRAINT "StaffAttendance_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAttendance" ADD CONSTRAINT "StaffAttendance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryCaptain" ADD CONSTRAINT "DeliveryCaptain_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryCaptain" ADD CONSTRAINT "DeliveryCaptain_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryJob" ADD CONSTRAINT "DeliveryJob_orderId_branchId_fkey" FOREIGN KEY ("orderId", "branchId") REFERENCES "Order"("id", "branchId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryJob" ADD CONSTRAINT "DeliveryJob_captainId_branchId_fkey" FOREIGN KEY ("captainId", "branchId") REFERENCES "DeliveryCaptain"("id", "branchId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantHours" ADD CONSTRAINT "RestaurantHours_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "one_open_attendance_shift" ON "StaffAttendance" ("userId") WHERE "clockOut" IS NULL;
ALTER TABLE "StaffAttendance" ADD CONSTRAINT "attendance_time_order" CHECK ("clockOut" IS NULL OR "clockOut" >= "clockIn");
ALTER TABLE "Branch" ADD CONSTRAINT "branch_commission_bounds" CHECK ("commissionBps" BETWEEN 0 AND 10000);
ALTER TABLE "Order" ADD CONSTRAINT "order_commission_bounds" CHECK ("commissionBps" BETWEEN 0 AND 10000);
ALTER TABLE "DeliveryJob" ADD CONSTRAINT "delivery_status" CHECK ("fee" >= 0 AND ("status" IN ('ASSIGNED', 'PICKED_UP', 'DELIVERED')) AND ("deliveredAt" IS NOT NULL) = ("status" = 'DELIVERED'));
