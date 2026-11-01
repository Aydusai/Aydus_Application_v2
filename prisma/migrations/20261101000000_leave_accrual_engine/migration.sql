-- Leave accrual engine (EL/SL/ML/PH), per "Leave Logic: Note for HRIS
-- Development". Purely additive: new nullable/defaulted columns on existing
-- tables, plus one brand-new table. Nothing existing is altered or dropped.

-- AlterTable: admin-set only, gates Menstrual Leave eligibility.
ALTER TABLE "User" ADD COLUMN "gender" TEXT;

-- AlterTable: running leave balances + bookkeeping for exit settlement.
ALTER TABLE "User" ADD COLUMN "elBalance" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "slBalance" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "mlBalance" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "monthsWorked" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "elCurrentQuarterCredit" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable: the working-day breakdown a LeaveWfhRequest resolves to once
-- decided (SL can overflow into EL, EL can overflow into unpaid LOP).
ALTER TABLE "LeaveWfhRequest" ADD COLUMN "workingDays" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "LeaveWfhRequest" ADD COLUMN "elDays" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "LeaveWfhRequest" ADD COLUMN "slDays" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "LeaveWfhRequest" ADD COLUMN "mlDays" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "LeaveWfhRequest" ADD COLUMN "lopDays" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "PublicHoliday" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PublicHoliday_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PublicHoliday_date_key" ON "PublicHoliday"("date");

-- CreateIndex
CREATE INDEX "PublicHoliday_date_idx" ON "PublicHoliday"("date");
