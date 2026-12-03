-- AlterTable
ALTER TABLE "Branch" ADD COLUMN     "reservationsEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "DiningReservation" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "sessionId" UUID,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "partySize" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiningReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HotelServiceRequest" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HotelServiceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventInquiry" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "leadId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "eventDate" DATE NOT NULL,
    "partySize" INTEGER NOT NULL,
    "email" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventInquiry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DiningReservation_reference_key" ON "DiningReservation"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "DiningReservation_sessionId_key" ON "DiningReservation"("sessionId");

-- CreateIndex
CREATE INDEX "DiningReservation_branchId_startsAt_idx" ON "DiningReservation"("branchId", "startsAt");

-- CreateIndex
CREATE INDEX "DiningReservation_userId_startsAt_idx" ON "DiningReservation"("userId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "DiningReservation_sessionId_tableId_key" ON "DiningReservation"("sessionId", "tableId");

-- CreateIndex
CREATE INDEX "HotelServiceRequest_bookingId_createdAt_idx" ON "HotelServiceRequest"("bookingId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "EventInquiry_reference_key" ON "EventInquiry"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "EventInquiry_leadId_key" ON "EventInquiry"("leadId");

-- CreateIndex
CREATE INDEX "EventInquiry_userId_createdAt_idx" ON "EventInquiry"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DiningTable_id_branchId_key" ON "DiningTable"("id", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "DiningSession_id_tableId_key" ON "DiningSession"("id", "tableId");

-- AddForeignKey
ALTER TABLE "DiningReservation" ADD CONSTRAINT "DiningReservation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiningReservation" ADD CONSTRAINT "DiningReservation_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiningReservation" ADD CONSTRAINT "DiningReservation_tableId_branchId_fkey" FOREIGN KEY ("tableId", "branchId") REFERENCES "DiningTable"("id", "branchId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiningReservation" ADD CONSTRAINT "DiningReservation_sessionId_tableId_fkey" FOREIGN KEY ("sessionId", "tableId") REFERENCES "DiningSession"("id", "tableId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HotelServiceRequest" ADD CONSTRAINT "HotelServiceRequest_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventInquiry" ADD CONSTRAINT "EventInquiry_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "BusinessRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventInquiry" ADD CONSTRAINT "EventInquiry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "DiningReservation"
  ADD CONSTRAINT "reservation_valid_window" CHECK ("endsAt" = "startsAt" + interval '90 minutes'),
  ADD CONSTRAINT "reservation_valid_party_size" CHECK ("partySize" BETWEEN 1 AND 40),
  ADD CONSTRAINT "reservation_valid_state" CHECK (
    ("status" IN ('CONFIRMED', 'CANCELLED', 'NO_SHOW') AND "sessionId" IS NULL) OR
    ("status" IN ('SEATED', 'COMPLETED') AND "sessionId" IS NOT NULL)
  ),
  ADD CONSTRAINT "no_overlapping_dining_reservations"
    EXCLUDE USING gist ("tableId" WITH =, tstzrange("startsAt", "endsAt", '[)') WITH &&)
    WHERE ("status" IN ('CONFIRMED', 'SEATED'));

ALTER TABLE "HotelServiceRequest"
  ADD CONSTRAINT "hotel_service_valid_status" CHECK ("status" IN ('NEW', 'ACKNOWLEDGED', 'RESOLVED', 'CANCELLED'));
CREATE UNIQUE INDEX "one_active_hotel_request_per_kind"
  ON "HotelServiceRequest" ("bookingId", "kind") WHERE ("status" IN ('NEW', 'ACKNOWLEDGED'));

ALTER TABLE "EventInquiry" ADD CONSTRAINT "event_inquiry_valid_party_size" CHECK ("partySize" BETWEEN 1 AND 5000);
