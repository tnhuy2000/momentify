-- AlterTable
ALTER TABLE "media_assets" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "media_assets_userId_archivedAt_createdAt_idx" ON "media_assets"("userId", "archivedAt", "createdAt");
