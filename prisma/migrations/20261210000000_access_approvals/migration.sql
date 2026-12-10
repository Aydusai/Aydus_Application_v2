-- Approval step for onboarding runs. Additive only: four nullable columns.
ALTER TABLE "AccessRun" ADD COLUMN "decidedById" TEXT;
ALTER TABLE "AccessRun" ADD COLUMN "decidedByEmail" TEXT;
ALTER TABLE "AccessRun" ADD COLUMN "decidedAt" TIMESTAMP(3);
ALTER TABLE "AccessRun" ADD COLUMN "decisionNote" TEXT;
