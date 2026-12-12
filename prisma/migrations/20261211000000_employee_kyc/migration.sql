-- KYC from the new-hire intake link. Additive only: one new table.
CREATE TABLE "EmployeeKyc" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "aadhaarNumber" TEXT NOT NULL,
    "panNumber" TEXT NOT NULL,
    "uan" TEXT,
    "bankName" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "ifsc" TEXT NOT NULL,
    "branchName" TEXT NOT NULL,
    "emergency1Name" TEXT NOT NULL,
    "emergency1Relation" TEXT NOT NULL,
    "emergency1Phone" TEXT NOT NULL,
    "emergency2Name" TEXT NOT NULL,
    "emergency2Relation" TEXT NOT NULL,
    "emergency2Phone" TEXT NOT NULL,
    "aadhaarFileKey" TEXT NOT NULL,
    "aadhaarFileName" TEXT NOT NULL,
    "panFileKey" TEXT NOT NULL,
    "panFileName" TEXT NOT NULL,
    "photoFileKey" TEXT NOT NULL,
    "photoFileName" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EmployeeKyc_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EmployeeKyc_userId_key" ON "EmployeeKyc"("userId");
ALTER TABLE "EmployeeKyc" ADD CONSTRAINT "EmployeeKyc_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
