-- Unverified office-sheet swipes, and the admin's decisions about sheet names.
-- New tables only.
CREATE TABLE "UnmatchedAttendance" (
    "id" TEXT NOT NULL,
    "sheetName" TEXT NOT NULL,
    "sheetEmail" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "time" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UnmatchedAttendance_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "UnmatchedAttendance_sheetName_sheetEmail_time_key" ON "UnmatchedAttendance"("sheetName", "sheetEmail", "time");
CREATE INDEX "UnmatchedAttendance_sheetName_sheetEmail_idx" ON "UnmatchedAttendance"("sheetName", "sheetEmail");

CREATE TABLE "AttendanceAlias" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "sheetName" TEXT NOT NULL,
    "sheetEmail" TEXT NOT NULL,
    "userId" TEXT,
    "ignored" BOOLEAN NOT NULL DEFAULT false,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceAlias_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AttendanceAlias_key_key" ON "AttendanceAlias"("key");
