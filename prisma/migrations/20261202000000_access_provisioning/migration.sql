-- AlterTable
ALTER TABLE "User" ADD COLUMN     "agreementSignedAt" TIMESTAMP(3),
ADD COLUMN     "backgroundCheckAt" TIMESTAMP(3),
ADD COLUMN     "jobRoleId" TEXT;

-- CreateTable
CREATE TABLE "OnboardingInvite" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "employmentType" TEXT NOT NULL,
    "createdById" TEXT,
    "createdByEmail" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnboardingInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobRole" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessApp" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'General',
    "tier" TEXT NOT NULL DEFAULT 'C',
    "connector" TEXT NOT NULL DEFAULT 'manual',
    "config" TEXT NOT NULL DEFAULT '{}',
    "levels" TEXT NOT NULL DEFAULT 'member',
    "ownerEmail" TEXT,
    "identity" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 100,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccessApp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobRoleApp" (
    "jobRoleId" TEXT NOT NULL,
    "appId" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'member',
    "params" TEXT NOT NULL DEFAULT '{}',

    CONSTRAINT "JobRoleApp_pkey" PRIMARY KEY ("jobRoleId","appId")
);

-- CreateTable
CREATE TABLE "AccessGrant" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "appId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "level" TEXT NOT NULL DEFAULT 'member',
    "params" TEXT NOT NULL DEFAULT '{}',
    "externalId" TEXT,
    "lastError" TEXT,
    "grantedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccessGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessRun" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "dryRun" BOOLEAN NOT NULL DEFAULT false,
    "startedById" TEXT,
    "startedByEmail" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AccessRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessRunStep" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "appId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "phase" INTEGER NOT NULL DEFAULT 2,
    "position" INTEGER NOT NULL DEFAULT 0,
    "level" TEXT NOT NULL DEFAULT 'member',
    "params" TEXT NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "externalId" TEXT,
    "message" TEXT,
    "error" TEXT,
    "secretOnce" TEXT,
    "taskTitle" TEXT,
    "ownerEmail" TEXT,
    "completedByEmail" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AccessRunStep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingInvite_tokenHash_key" ON "OnboardingInvite"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "JobRole_key_key" ON "JobRole"("key");

-- CreateIndex
CREATE UNIQUE INDEX "AccessApp_key_key" ON "AccessApp"("key");

-- CreateIndex
CREATE INDEX "JobRoleApp_appId_idx" ON "JobRoleApp"("appId");

-- CreateIndex
CREATE INDEX "AccessGrant_appId_idx" ON "AccessGrant"("appId");

-- CreateIndex
CREATE INDEX "AccessGrant_status_idx" ON "AccessGrant"("status");

-- CreateIndex
CREATE UNIQUE INDEX "AccessGrant_userId_appId_key" ON "AccessGrant"("userId", "appId");

-- CreateIndex
CREATE INDEX "AccessRun_userId_startedAt_idx" ON "AccessRun"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "AccessRun_status_idx" ON "AccessRun"("status");

-- CreateIndex
CREATE INDEX "AccessRunStep_runId_phase_position_idx" ON "AccessRunStep"("runId", "phase", "position");

-- CreateIndex
CREATE UNIQUE INDEX "AccessRunStep_runId_appId_action_key" ON "AccessRunStep"("runId", "appId", "action");

-- CreateIndex
CREATE INDEX "User_jobRoleId_idx" ON "User"("jobRoleId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_jobRoleId_fkey" FOREIGN KEY ("jobRoleId") REFERENCES "JobRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobRoleApp" ADD CONSTRAINT "JobRoleApp_jobRoleId_fkey" FOREIGN KEY ("jobRoleId") REFERENCES "JobRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobRoleApp" ADD CONSTRAINT "JobRoleApp_appId_fkey" FOREIGN KEY ("appId") REFERENCES "AccessApp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessGrant" ADD CONSTRAINT "AccessGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessGrant" ADD CONSTRAINT "AccessGrant_appId_fkey" FOREIGN KEY ("appId") REFERENCES "AccessApp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessRun" ADD CONSTRAINT "AccessRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessRunStep" ADD CONSTRAINT "AccessRunStep_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AccessRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessRunStep" ADD CONSTRAINT "AccessRunStep_appId_fkey" FOREIGN KEY ("appId") REFERENCES "AccessApp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

