-- Ledger columns behind the leave balance card (accrued / used / lapsed).
-- Purely additive. "Used" is deliberately not stored: it's summed from
-- approved LeaveWfhRequest rows.
ALTER TABLE "User" ADD COLUMN "elAccrued" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "slAccrued" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "elLapsed" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "leaveCreditedMonth" TEXT;
