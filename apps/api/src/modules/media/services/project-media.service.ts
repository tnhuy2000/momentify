import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ProjectStatus, UserStatus } from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';
import { MEDIA_PROJECT_MAX_IMAGES } from '../constants/media-quota.constants';
import {
  mediaMetadataSelect,
  readyPrivateImageWhere,
  mediaOperationSelect,
} from '../constants/media-management.constants';
import {
  assertActorId,
  assertMediaId,
  assertOptimizedKey,
  serializeMedia,
} from '../utils/media-management.util';
import { mediaOwnerTransaction } from '../utils/media-owner-lock.util';

@Injectable()
export class ProjectMediaService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, projectId: string) {
    assertActorId(userId);
    assertMediaId(projectId);
    const user = await this.prisma.user.findFirst({
      where: { id: userId, status: UserStatus.ACTIVE },
      select: { id: true },
    });
    if (!user) throw new UnauthorizedException();
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, userId },
      select: {
        id: true,
        mediaLinks: {
          where: {
            media: {
              is: { ...readyPrivateImageWhere, userId, archivedAt: null },
            },
          },
          orderBy: { position: 'asc' },
          select: { position: true, media: { select: mediaMetadataSelect } },
        },
      },
    });
    if (!project) throw new NotFoundException('Không tìm thấy thiệp');
    return {
      projectId,
      items: project.mediaLinks.map((link) => ({
        position: link.position,
        media: serializeMedia(link.media),
      })),
    };
  }

  async replace(userId: string, projectId: string, mediaIds: string[]) {
    assertActorId(userId);
    assertMediaId(projectId);
    if (
      !Array.isArray(mediaIds) ||
      mediaIds.length > MEDIA_PROJECT_MAX_IMAGES ||
      new Set(mediaIds).size !== mediaIds.length
    ) {
      throw new BadRequestException('Danh sách tối đa 30 ảnh khác nhau');
    }
    for (const id of mediaIds) assertMediaId(id);
    return mediaOwnerTransaction(this.prisma, userId, async (tx) => {
      // Serialize with project writes (status transitions, deletion).
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "projects" WHERE "id" = ${projectId} AND "userId" = ${userId} FOR UPDATE
      `;
      if (rows.length !== 1)
        throw new NotFoundException('Không tìm thấy thiệp');
      const project = await tx.project.findFirst({
        where: { id: projectId, userId },
        select: { status: true, expiresAt: true },
      });
      if (!project) throw new NotFoundException('Không tìm thấy thiệp');
      if (
        (project.status !== ProjectStatus.DRAFT &&
          project.status !== ProjectStatus.UNPUBLISHED) ||
        (project.expiresAt !== null && project.expiresAt <= new Date())
      ) {
        throw new ConflictException(
          'Chỉ có thể sửa ảnh của thiệp nháp hoặc chưa xuất bản còn hạn',
        );
      }
      const assets = await tx.mediaAsset.findMany({
        where: {
          ...readyPrivateImageWhere,
          archivedAt: null,
          userId,
          id: { in: mediaIds },
        },
        select: mediaOperationSelect,
      });
      if (assets.length !== mediaIds.length)
        throw new NotFoundException('Có ảnh không tồn tại hoặc không khả dụng');
      for (const asset of assets) assertOptimizedKey(asset);
      await tx.projectMedia.deleteMany({ where: { projectId } });
      if (mediaIds.length) {
        await tx.projectMedia.createMany({
          data: mediaIds.map((mediaId, position) => ({
            projectId,
            mediaId,
            position,
          })),
        });
      }
      return { projectId, mediaIds, count: mediaIds.length };
    });
  }
}
