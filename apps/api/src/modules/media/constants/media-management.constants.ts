import { MediaBucket, MediaStatus, MediaType } from '@prisma/client';
import type { Prisma } from '@prisma/client';

export const MEDIA_LIST_PAGE_SIZE = 20;
export const MEDIA_LIST_MAX_PAGE = 10_000;
export const MEDIA_LIST_MAX_LIMIT = 50;
export const MEDIA_PREVIEW_TTL_SECONDS = 300;

// READY must mean sanitized and optimized; legacy UPLOADED is excluded.
export const readyPrivateImageWhere = {
  status: MediaStatus.READY,
  type: MediaType.IMAGE,
  bucket: MediaBucket.PRIVATE,
  storageProvider: 's3',
  mimeType: 'image/webp',
  publicUrl: null,
} satisfies Prisma.MediaAssetWhereInput;

export const mediaMetadataSelect = {
  id: true,
  fileName: true,
  originalName: true,
  mimeType: true,
  sizeBytes: true,
  originalSizeBytes: true,
  type: true,
  status: true,
  bucket: true,
  width: true,
  height: true,
  createdAt: true,
  updatedAt: true,
  archivedAt: true,
} satisfies Prisma.MediaAssetSelect;

export const adminMediaMetadataSelect = {
  ...mediaMetadataSelect,
  userId: true,
} satisfies Prisma.MediaAssetSelect;

export const mediaOperationSelect = {
  id: true,
  userId: true,
  fileName: true,
  storageKey: true,
  archivedAt: true,
} satisfies Prisma.MediaAssetSelect;
