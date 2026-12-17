/*
  Warnings:

  - Added the required column `updatedAt` to the `media_assets` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "MediaBucket" AS ENUM ('PRIVATE', 'PUBLIC');

-- CreateEnum
CREATE TYPE "MediaType" AS ENUM ('IMAGE', 'AUDIO', 'VIDEO');

-- CreateEnum
CREATE TYPE "MediaStatus" AS ENUM ('PENDING', 'UPLOADED', 'PROCESSING', 'READY', 'FAILED', 'DELETING');

-- AlterTable
ALTER TABLE "media_assets" ADD COLUMN     "bucket" "MediaBucket" NOT NULL DEFAULT 'PRIVATE',
ADD COLUMN     "originalName" TEXT,
ADD COLUMN     "originalSizeBytes" BIGINT,
ADD COLUMN     "status" "MediaStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "storageProvider" TEXT NOT NULL DEFAULT 's3',
ADD COLUMN     "type" "MediaType" NOT NULL DEFAULT 'IMAGE',
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL,
ALTER COLUMN "publicUrl" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "media_assets_status_updatedAt_idx" ON "media_assets"("status", "updatedAt");
