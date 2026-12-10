-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "termsAcceptedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Booking_status_hostResponseDeadline_idx" ON "Booking"("status", "hostResponseDeadline");

-- CreateIndex
CREATE INDEX "Booking_status_paymentDeadline_idx" ON "Booking"("status", "paymentDeadline");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_providerOrderId_key" ON "Payment"("providerOrderId");

-- CreateIndex
CREATE INDEX "EmailLog_bookingId_kind_idx" ON "EmailLog"("bookingId", "kind");
