-- AlterTable
ALTER TABLE "Board" ADD COLUMN "slug" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Board_slug_key" ON "Board"("slug");
