-- Change probability from INTEGER to DOUBLE PRECISION for 0.5-step values
ALTER TABLE "Task" ALTER COLUMN "probability" TYPE DOUBLE PRECISION;

-- Add weeklyGoalCampaignId for linking weekly goals to a Campaign/Division
ALTER TABLE "Task" ADD COLUMN "weeklyGoalCampaignId" TEXT;
ALTER TABLE "Task" ADD CONSTRAINT "Task_weeklyGoalCampaignId_fkey"
  FOREIGN KEY ("weeklyGoalCampaignId") REFERENCES "Campaign"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
