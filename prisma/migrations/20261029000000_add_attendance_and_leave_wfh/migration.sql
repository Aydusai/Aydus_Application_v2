-- New Attendance + Leave/WFH modules. Purely additive: one new nullable
-- column on an existing table, plus two brand-new tables. Nothing existing
-- is altered, dropped, or backfilled.
--
-- AttendanceEvent is shaped to match the office's existing badge-access
-- export one-for-one (Date, Time, Name, Email, Company — one row per
-- clock event), so a later export can line it up against that log with no
-- reshaping: see prisma/schema.prisma for the full rationale.

-- AlterTable: who approves this person's Leave/WFH requests (new module).
ALTER TABLE "User" ADD COLUMN "managerId" TEXT;
ALTER TABLE "User" ADD CONSTRAINT "User_managerId_fkey"
  FOREIGN KEY ("managerId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable: OFFICE | REMOTE — admin-set, governs who may clock in online.
ALTER TABLE "User" ADD COLUMN "workMode" TEXT NOT NULL DEFAULT 'OFFICE';

-- CreateIndex
CREATE INDEX "User_managerId_idx" ON "User"("managerId");

-- CreateTable
CREATE TABLE "AttendanceEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "time" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AttendanceEvent_userId_date_idx" ON "AttendanceEvent"("userId", "date");

-- AddForeignKey
ALTER TABLE "AttendanceEvent" ADD CONSTRAINT "AttendanceEvent_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "LeaveWfhRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "approverId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveWfhRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeaveWfhRequest_userId_idx" ON "LeaveWfhRequest"("userId");

-- CreateIndex
CREATE INDEX "LeaveWfhRequest_approverId_idx" ON "LeaveWfhRequest"("approverId");

-- CreateIndex
CREATE INDEX "LeaveWfhRequest_status_idx" ON "LeaveWfhRequest"("status");

-- AddForeignKey
ALTER TABLE "LeaveWfhRequest" ADD CONSTRAINT "LeaveWfhRequest_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveWfhRequest" ADD CONSTRAINT "LeaveWfhRequest_approverId_fkey"
  FOREIGN KEY ("approverId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
