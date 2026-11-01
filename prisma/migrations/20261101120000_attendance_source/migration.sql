-- Distinguish AttendanceEvent rows clocked in online from ones ingested by
-- uploading the office's badge-access export. Purely additive and internal —
-- nothing in the exported .xlsx shows this column.

ALTER TABLE "AttendanceEvent" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'ONLINE';

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceEvent_userId_time_source_key" ON "AttendanceEvent"("userId", "time", "source");
