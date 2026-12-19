import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, UserRole, UserStatus } from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';
import {
  adminMediaMetadataSelect,
  mediaMetadataSelect,
  mediaOperationSelect,
  MEDIA_PREVIEW_TTL_SECONDS,
  readyPrivateImageWhere,
} from '../constants/media-management.constants';
import type { QueryAdminMediaDto, QueryMediaDto } from '../dto/query-media.dto';
import { STORAGE_PROVIDER } from '../storage/storage.constants';
import type { StorageProvider } from '../storage/storage-provider.interface';
import {
  assertActorId,
  assertMediaId,
  assertOptimizedKey,
  pageMeta,
  parseMediaQuery,
  serializeMedia,
} from '../utils/media-management.util';
import { MediaReferenceService } from './media-reference.service';

const missing = () => new NotFoundException('Không tìm thấy ảnh');
const activeImageWhere = { ...readyPrivateImageWhere, archivedAt: null };

@Injectable()
export class MediaManagementService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    private readonly references: MediaReferenceService,
  ) {}

  private async assertActiveActor(actorId: string, admin = false) {
    assertActorId(actorId);
    const user = await this.prisma.user.findFirst({
      where: { id: actorId, status: UserStatus.ACTIVE },
      select: { role: true },
    });
    if (!user) throw new UnauthorizedException();
    if (
      admin &&
      user.role !== UserRole.ADMIN &&
      user.role !== UserRole.SUPER_ADMIN
    ) {
      throw new ForbiddenException('Bạn không có quyền quản lý media');
    }
  }

  async findAllMine(actorId: string, query: QueryMediaDto) {
    await this.assertActiveActor(actorId);
    const { page, limit, where: filters } = parseMediaQuery(query);
    const where: Prisma.MediaAssetWhereInput = {
      ...filters,
      ...readyPrivateImageWhere,
      userId: actorId,
    };
    const [items, total] = await this.prisma.$transaction(
      [
        this.prisma.mediaAsset.findMany({
          where,
          select: mediaMetadataSelect,
          skip: (page - 1) * limit,
          take: limit,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        this.prisma.mediaAsset.count({ where }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return {
      items: items.map(serializeMedia),
      meta: pageMeta(page, limit, total),
    };
  }

  async findOneMine(actorId: string, id: string) {
    await this.assertActiveActor(actorId);
    assertMediaId(id);
    const asset = await this.prisma.mediaAsset.findFirst({
      where: { ...activeImageWhere, id, userId: actorId },
      select: mediaMetadataSelect,
    });
    if (!asset) throw missing();
    return serializeMedia(asset);
  }

  async previewMine(actorId: string, id: string) {
    await this.assertActiveActor(actorId);
    assertMediaId(id);
    const asset = await this.prisma.mediaAsset.findFirst({
      where: { ...activeImageWhere, id, userId: actorId },
      select: mediaOperationSelect,
    });
    if (!asset) throw missing();
    assertOptimizedKey(asset);
    try {
      const url = await this.storage.getSignedReadUrl(
        asset.storageKey,
        MEDIA_PREVIEW_TTL_SECONDS,
      );
      return { id: asset.id, url, expiresIn: MEDIA_PREVIEW_TTL_SECONDS };
    } catch {
      // Never expose SDK errors, keys or signed query parameters.
      throw new ServiceUnavailableException('Chưa thể tạo đường dẫn xem ảnh');
    }
  }

  async archiveMine(actorId: string, id: string) {
    await this.assertActiveActor(actorId);
    assertMediaId(id);
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const asset = await tx.mediaAsset.findFirst({
            where: { ...activeImageWhere, id, userId: actorId },
            select: mediaOperationSelect,
          });
          if (!asset) throw missing();
          assertOptimizedKey(asset);

          let isUsed: boolean;
          try {
            // Constant SQL only. Local to this transaction/connection.
            await tx.$queryRaw`SELECT set_config('statement_timeout', '3000', true)`;
            isUsed = await this.references.hasKnownReference(
              tx,
              asset.id,
              asset.fileName,
            );
          } catch {
            throw new ServiceUnavailableException(
              'Chưa thể kiểm tra ảnh đang được sử dụng',
            );
          }
          if (isUsed)
            throw new ConflictException(
              'Ảnh có thể đang được sử dụng; hãy gỡ ảnh khỏi nội dung trước',
            );

          // Logical archive only; no R2 delete, no transition to DELETING.
          const archivedAt = new Date();
          const result = await tx.mediaAsset.updateMany({
            where: { ...activeImageWhere, id, userId: actorId },
            data: { archivedAt },
          });
          if (result.count !== 1)
            throw new ConflictException('Ảnh đã thay đổi, vui lòng thử lại');
          return {
            id,
            archivedAt,
            message: 'Ảnh đã được chuyển vào thư viện đã xóa',
          };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 2000,
          timeout: 6000,
        },
      );
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === 'P2034')
        throw new ConflictException('Ảnh đã thay đổi, vui lòng thử lại');
      if (code === 'P2028')
        throw new ServiceUnavailableException(
          'Chưa thể cập nhật thư viện, vui lòng thử lại',
        );
      throw error;
    }
  }

  async restoreMine(actorId: string, id: string) {
    await this.assertActiveActor(actorId);
    assertMediaId(id);
    const result = await this.prisma.mediaAsset.updateMany({
      where: {
        ...readyPrivateImageWhere,
        id,
        userId: actorId,
        archivedAt: { not: null },
      },
      data: { archivedAt: null },
    });
    if (result.count !== 1) throw missing();
    return { id, archivedAt: null, message: 'Đã khôi phục ảnh' };
  }

  async findAllAdmin(actorId: string, query: QueryAdminMediaDto) {
    await this.assertActiveActor(actorId, true);
    const { page, limit, where } = parseMediaQuery(query, true);
    const [items, total] = await this.prisma.$transaction(
      [
        this.prisma.mediaAsset.findMany({
          where,
          select: adminMediaMetadataSelect,
          skip: (page - 1) * limit,
          take: limit,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        this.prisma.mediaAsset.count({ where }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return {
      items: items.map(serializeMedia),
      meta: pageMeta(page, limit, total),
    };
  }

  async findOneAdmin(actorId: string, id: string) {
    await this.assertActiveActor(actorId, true);
    assertMediaId(id);
    const asset = await this.prisma.mediaAsset.findUnique({
      where: { id },
      select: adminMediaMetadataSelect,
    });
    if (!asset) throw missing();
    return serializeMedia(asset);
  }
}
