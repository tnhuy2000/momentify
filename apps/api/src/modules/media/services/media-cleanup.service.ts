import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  MediaBucket,
  MediaStatus,
  MediaType,
  Prisma,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';
import {
  MEDIA_CLEANUP_BATCH_SIZE,
  MEDIA_CLEANUP_STALE_MS,
} from '../constants/media-quota.constants';
import { STORAGE_PROVIDER } from '../storage/storage.constants';
import type {
  StorageProvider,
  StorageObjectMetadata,
} from '../storage/storage-provider.interface';
import {
  assertActorId,
  assertMediaId,
  assertOptimizedKey,
} from '../utils/media-management.util';
import { MediaReferenceService } from './media-reference.service';

const candidateSelect = {
  id: true,
  userId: true,
  fileName: true,
  storageKey: true,
  status: true,
  sizeBytes: true,
  updatedAt: true,
  cleanupStartedAt: true,
} satisfies Prisma.MediaAssetSelect;

type Candidate = Prisma.MediaAssetGetPayload<{
  select: typeof candidateSelect;
}>;

function candidateWhere(now = new Date()): Prisma.MediaAssetWhereInput {
  return {
    bucket: MediaBucket.PRIVATE,
    type: MediaType.IMAGE,
    storageProvider: 's3',
    mimeType: 'image/webp',
    publicUrl: null,
    archivedAt: null,
    updatedAt: { lt: new Date(now.getTime() - MEDIA_CLEANUP_STALE_MS) },
    OR: [
      {
        status: { in: [MediaStatus.PENDING, MediaStatus.FAILED] },
        cleanupStartedAt: null,
      },
      { status: MediaStatus.DELETING, cleanupStartedAt: { not: null } },
    ],
  };
}

function summarize(asset: Candidate) {
  return {
    id: asset.id,
    userId: asset.userId,
    status: asset.status,
    sizeBytes: asset.sizeBytes.toString(),
    updatedAt: asset.updatedAt,
    cleanupStartedAt: asset.cleanupStartedAt,
  };
}

@Injectable()
export class MediaCleanupService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    private readonly references: MediaReferenceService,
  ) {}

  private async assertAdmin(userId: string) {
    assertActorId(userId);
    const user = await this.prisma.user.findFirst({
      where: { id: userId, status: UserStatus.ACTIVE },
      select: { role: true },
    });
    if (!user) throw new UnauthorizedException();
    if (user.role !== UserRole.ADMIN && user.role !== UserRole.SUPER_ADMIN)
      throw new ForbiddenException();
  }

  async listCandidates(userId: string, page = 1) {
    await this.assertAdmin(userId);
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000)
      throw new BadRequestException('Trang không hợp lệ');
    const where = candidateWhere();
    const assets = await this.prisma.mediaAsset.findMany({
      where,
      select: candidateSelect,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * MEDIA_CLEANUP_BATCH_SIZE,
      take: MEDIA_CLEANUP_BATCH_SIZE + 1,
    });
    return {
      items: assets.slice(0, MEDIA_CLEANUP_BATCH_SIZE).map(summarize),
      page,
      hasNextPage: assets.length > MEDIA_CLEANUP_BATCH_SIZE,
    };
  }

  async inspectAdmin(userId: string, id: string) {
    await this.assertAdmin(userId);
    return this.inspect(id);
  }

  private async findCandidate(id: string) {
    assertMediaId(id);
    const asset = await this.prisma.mediaAsset.findFirst({
      where: { id, ...candidateWhere() },
      select: candidateSelect,
    });
    if (!asset)
      throw new NotFoundException(
        'Không tìm thấy media chờ đối soát đủ điều kiện',
      );
    assertOptimizedKey(asset);
    return asset;
  }

  private async head(asset: Candidate): Promise<StorageObjectMetadata | null> {
    try {
      return await this.storage.head({
        bucket: 'private',
        key: asset.storageKey,
      });
    } catch {
      throw new ServiceUnavailableException(
        'Không thể xác minh object trên storage',
      );
    }
  }

  private matches(asset: Candidate, object: StorageObjectMetadata) {
    return (
      Number.isSafeInteger(object.sizeBytes) &&
      object.sizeBytes > 0 &&
      BigInt(object.sizeBytes) === asset.sizeBytes &&
      object.contentType === 'image/webp'
    );
  }

  async inspect(id: string) {
    const asset = await this.findCandidate(id);
    const object = await this.head(asset);
    return {
      ...summarize(asset),
      observation:
        object === null
          ? 'MISSING_OR_UNVERIFIED'
          : this.matches(asset, object)
            ? 'PRESENT_MATCH'
            : 'PRESENT_MISMATCH',
      objectSizeBytes: object?.sizeBytes?.toString() ?? null,
      // An observation is neither approval to delete nor proof a PUT never committed.
      action: 'MANUAL_REVIEW',
    };
  }

  /**
   * CLI ONLY. Offline operation against a verified disposable development DB/bucket.
   * No HTTP endpoint, no cron, no automatic purge.
   */
  async purgeOffline(id: string, confirmed: boolean) {
    if (
      !confirmed ||
      !['development', 'test'].includes(process.env.NODE_ENV ?? '') ||
      process.env.MEDIA_CLEANUP_ALLOW_DELETE !== 'true'
    ) {
      throw new ForbiddenException(
        'Chỉ cho phép cleanup thủ công trong môi trường test đã xác nhận',
      );
    }
    assertMediaId(id);
    // Start with read-only storage check; mismatch means retain record and bytes.
    const initial = await this.findCandidate(id);
    const before = await this.head(initial);
    if (before && !this.matches(initial, before))
      throw new ConflictException(
        'Object không khớp metadata, cần kiểm tra thủ công',
      );

    // Claim durable DELETING record; re-read eligibility and all known references.
    const claimed = await this.prisma.$transaction(
      async (tx) => {
        const asset = await tx.mediaAsset.findFirst({
          where: {
            id,
            AND: [candidateWhere(), { updatedAt: initial.updatedAt }],
          },
          select: candidateSelect,
        });
        if (
          !asset ||
          asset.storageKey !== initial.storageKey ||
          asset.sizeBytes !== initial.sizeBytes
        ) {
          throw new ConflictException('Media đã thay đổi');
        }
        assertOptimizedKey(asset);
        await tx.$queryRaw`SELECT set_config('statement_timeout', '3000', true)`;
        if (
          await this.references.hasKnownReference(tx, asset.id, asset.fileName)
        ) {
          throw new ConflictException('Media có thể đang được sử dụng');
        }
        const cleanupStartedAt = new Date();
        const result = await tx.mediaAsset.updateMany({
          where: {
            id,
            AND: [
              candidateWhere(),
              { updatedAt: asset.updatedAt, status: asset.status },
            ],
          },
          data: { status: MediaStatus.DELETING, cleanupStartedAt },
        });
        if (result.count !== 1)
          throw new ConflictException('Media đã thay đổi');
        return { ...asset, cleanupStartedAt };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 2000,
        timeout: 6000,
      },
    );

    // Storage calls stay outside DB transaction. A failure leaves DELETING charged.
    // Must have stopped/drained ALL upload/writer processes and confirmed bucket identity.
    try {
      await this.storage.delete({ bucket: 'private', key: claimed.storageKey });
      if ((await this.head(claimed)) !== null) {
        throw new Error('Object still present');
      }
    } catch {
      throw new ServiceUnavailableException(
        'Chưa xác nhận xóa object; vẫn giữ quota và record DELETING',
      );
    }

    const result = await this.prisma.mediaAsset.deleteMany({
      where: {
        id,
        storageKey: claimed.storageKey,
        status: MediaStatus.DELETING,
        cleanupStartedAt: claimed.cleanupStartedAt,
        publicUrl: null,
      },
    });
    if (result.count !== 1)
      throw new ConflictException('Chưa xác nhận giải phóng record');
    return { id, releasedBytes: claimed.sizeBytes.toString(), deleted: true };
  }
}
