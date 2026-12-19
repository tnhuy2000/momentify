-- AlterTable
ALTER TABLE "media_assets" ADD COLUMN     "cleanupStartedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "project_media" (
    "projectId" TEXT NOT NULL,
    "mediaId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_media_pkey" PRIMARY KEY ("projectId","mediaId")
);

-- CreateTable
CREATE TABLE "theme_version_media" (
    "themeVersionId" TEXT NOT NULL,
    "mediaId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "theme_version_media_pkey" PRIMARY KEY ("themeVersionId","mediaId")
);

-- CreateIndex
CREATE INDEX "project_media_mediaId_idx" ON "project_media"("mediaId");

-- CreateIndex
CREATE UNIQUE INDEX "project_media_projectId_position_key" ON "project_media"("projectId", "position");

-- CreateIndex
CREATE INDEX "theme_version_media_mediaId_idx" ON "theme_version_media"("mediaId");

-- AddForeignKey
ALTER TABLE "project_media" ADD CONSTRAINT "project_media_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_media" ADD CONSTRAINT "project_media_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theme_version_media" ADD CONSTRAINT "theme_version_media_themeVersionId_fkey" FOREIGN KEY ("themeVersionId") REFERENCES "theme_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theme_version_media" ADD CONSTRAINT "theme_version_media_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
