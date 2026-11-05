-- Lets leave taken under the old Time Off module be copied into Leaves & WFH
-- as history. legacyId records which old LeaveRequest a row came from, so an
-- import can be run again without duplicating. Additive only.
ALTER TABLE "LeaveWfhRequest" ADD COLUMN "legacyId" TEXT;
CREATE UNIQUE INDEX "LeaveWfhRequest_legacyId_key" ON "LeaveWfhRequest"("legacyId");
