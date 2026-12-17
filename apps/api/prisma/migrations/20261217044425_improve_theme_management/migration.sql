/*
  Warnings:

  - You are about to drop the column `config` on the `theme_versions` table. All the data in the column will be lost.
  - You are about to drop the column `schemaVersion` on the `theme_versions` table. All the data in the column will be lost.
  - You are about to drop the column `currency` on the `themes` table. All the data in the column will be lost.
  - You are about to drop the column `thumbnailUrl` on the `themes` table. All the data in the column will be lost.
  - Added the required column `schema` to the `theme_versions` table without a default value. This is not possible if the table is not empty.

*/
-- DropForeignKey
ALTER TABLE "theme_versions" DROP CONSTRAINT "theme_versions_themeId_fkey";

-- DropIndex
DROP INDEX "theme_versions_themeId_isPublished_idx";

-- AlterTable
ALTER TABLE "theme_versions" DROP COLUMN "config",
DROP COLUMN "schemaVersion",
ADD COLUMN     "description" TEXT,
ADD COLUMN     "name" TEXT,
ADD COLUMN     "schema" JSONB NOT NULL,
ADD COLUMN     "styles" JSONB,
ADD COLUMN     "thumbnail" TEXT;

-- AlterTable
ALTER TABLE "themes" DROP COLUMN "currency",
DROP COLUMN "thumbnailUrl",
ADD COLUMN     "compareAtPrice" DECIMAL(12,2),
ADD COLUMN     "currentVersionId" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "previewUrl" TEXT,
ADD COLUMN     "thumbnail" TEXT,
ALTER COLUMN "price" SET DEFAULT 0,
ALTER COLUMN "price" SET DATA TYPE DECIMAL(12,2);

-- CreateIndex
CREATE INDEX "theme_versions_themeId_createdAt_idx" ON "theme_versions"("themeId", "createdAt");

-- AddForeignKey
ALTER TABLE "themes" ADD CONSTRAINT "themes_currentVersionId_fkey" FOREIGN KEY ("currentVersionId") REFERENCES "theme_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theme_versions" ADD CONSTRAINT "theme_versions_themeId_fkey" FOREIGN KEY ("themeId") REFERENCES "themes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
