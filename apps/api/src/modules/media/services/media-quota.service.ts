import {
  Injectable,
  PayloadTooLargeException,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  MediaBucket,
  MediaStatus,
  MediaType,
  UserStatus,
} from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';
import {
  MEDIA_USER_QUOTA_BYTES,
  MEDIA_PROJECT_MAX_IMAGES,
} from '../constants/media-quota.constants';
import { MEDIA_MAX_OUTPUT_BYTES } from '../constants/media-upload.constants';
import {
  assertActorId,
  assertOptimizedKey,
} from '../utils/media-management.util';
import { mediaOwnerTransaction } from '../utils/media-owner-lock.util';

export type ReserveImageInput = {
  fileName: string;
  originalName: string;
  storageKey: string;
  sizeBytes: bigint;
  originalSizeBytes: bigint;
  width: number;
  height: number;
};

@Injectable()
export class MediaQuotaService {
  constructor(private readonly prisma: PrismaService) {}

  private async usage(db: Prisma.TransactionClient, userId: string) {
    // All rows, including uncertain PENDING/FAILED/DELETING and archived assets.
    const value = await db.mediaAsset.aggregate({
      where: { userId },
      _sum: { sizeBytes: true },
      _count: { _all: true },
    });
    const used = value._sum.sizeBytes ?? 0n;
    if (used < 0n) throw new Error('Invalid stored media usage');
    return { used, count: value._count._all };
  }

  async getUsage(userId: string) {
    assertActorId(userId);
    const user = await this.prisma.user.findFirst({
      where: { id: userId, status: UserStatus.ACTIVE },
      select: { id: true },
    });
    if (!user) throw new UnauthorizedException();
    const { used, count } = await this.usage(this.prisma, userId);
    return {
      quotaBytes: MEDIA_USER_QUOTA_BYTES.toString(),
      usedBytes: used.toString(),
      remainingBytes: (used >= MEDIA_USER_QUOTA_BYTES
        ? 0n
        : MEDIA_USER_QUOTA_BYTES - used
      ).toString(),
      assetCount: count,
      maxProjectImages: MEDIA_PROJECT_MAX_IMAGES,
    };
  }

  async reserveImage(userId: string, input: ReserveImageInput) {
    assertActorId(userId);
    assertOptimizedKey({
      userId,
      fileName: input.fileName,
      storageKey: input.storageKey,
    });
    if (
      typeof input.sizeBytes !== 'bigint' ||
      input.sizeBytes <= 0n ||
      input.sizeBytes > BigInt(MEDIA_MAX_OUTPUT_BYTES) ||
      typeof input.originalSizeBytes !== 'bigint' ||
      input.originalSizeBytes <= 0n
    ) {
      throw new BadRequestException('Dung lượng media không hợp lệ');
    }
    return mediaOwnerTransaction(this.prisma, userId, async (tx) => {
      const { used } = await this.usage(tx, userId);
      const remaining =
        used >= MEDIA_USER_QUOTA_BYTES ? 0n : MEDIA_USER_QUOTA_BYTES - used;
      if (input.sizeBytes > remaining) {
        throw new PayloadTooLargeException({
          message: 'Bạn đã vượt giới hạn dung lượng lưu trữ',
          code: 'MEDIA_QUOTA_EXCEEDED',
          quotaBytes: MEDIA_USER_QUOTA_BYTES.toString(),
          usedBytes: used.toString(),
          remainingBytes: remaining.toString(),
          requiredBytes: input.sizeBytes.toString(),
        });
      }
      return tx.mediaAsset.create({
        data: {
          userId,
          fileName: input.fileName,
          storageKey: input.storageKey,
          originalName: input.originalName,
          width: input.width,
          height: input.height,
          sizeBytes: input.sizeBytes,
          originalSizeBytes: input.originalSizeBytes,
          mimeType: 'image/webp',
          storageProvider: 's3',
          publicUrl: null,
          bucket: MediaBucket.PRIVATE,
          type: MediaType.IMAGE,
          status: MediaStatus.PENDING,
        },
        select: { id: true },
      });
    });
  }
}
