import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  CategoryStatus,
  Prisma,
  ProjectStatus,
  ThemeStatus,
} from '@prisma/client';
import { handlePrismaError } from '../../common/utils/prisma-error.util';
import { PrismaService } from '../../database/prisma.service';
import { isStoredProjectSlug } from './utils/project-slug.util';
import {
  calculateProjectExpiration,
  DAY_MS,
  dueProjectFilter,
  effectiveProjectStatus,
  hasReachedExpiration,
  PROJECT_LIFETIME_DAYS,
} from './utils/project-expiration.util';

const lifecycleSelect = {
  id: true,
  slug: true,
  status: true,
  publishedAt: true,
  expiresAt: true,
  updatedAt: true,
  themeId: true,
  themeVersionId: true,
  theme: {
    select: {
      price: true,
      status: true,
      deletedAt: true,
      category: { select: { status: true, deletedAt: true } },
    },
  },
  themeVersion: { select: { id: true, themeId: true, isPublished: true } },
} satisfies Prisma.ProjectSelect;

type LifecycleProject = Prisma.ProjectGetPayload<{
  select: typeof lifecycleSelect;
}>;

@Injectable()
export class ProjectLifecycleService {
  constructor(private readonly prisma: PrismaService) {}

  private assertIdentity(userId: string, id: string) {
    if (typeof userId !== 'string' || !userId.trim()) {
      throw new UnauthorizedException('Bạn chưa đăng nhập');
    }
    if (
      typeof id !== 'string' ||
      !id.trim() ||
      id !== id.trim() ||
      id.length > 128 ||
      id.includes('\u0000')
    ) {
      throw new BadRequestException('Project ID không hợp lệ');
    }
  }

  private async readOwned(
    db: Prisma.TransactionClient,
    userId: string,
    id: string,
  ) {
    const project = await db.project.findFirst({
      where: { id, userId },
      select: lifecycleSelect,
    });
    if (!project) throw new NotFoundException('Không tìm thấy thiệp');
    return project;
  }

  private hasValidPublication(p: LifecycleProject) {
    return (
      p.publishedAt !== null &&
      isStoredProjectSlug(p.slug) &&
      p.themeVersion?.id === p.themeVersionId &&
      p.themeVersion?.themeId === p.themeId &&
      p.themeVersion?.isPublished === true
    );
  }

  private isThemeAvailable(p: LifecycleProject) {
    return (
      p.theme.status === ThemeStatus.PUBLISHED &&
      p.theme.deletedAt === null &&
      p.theme.category.status === CategoryStatus.ACTIVE &&
      p.theme.category.deletedAt === null
    );
  }

  private metadata(p: LifecycleProject, now: Date) {
    const status = effectiveProjectStatus(p, now);
    const renewable =
      status === ProjectStatus.EXPIRED &&
      hasReachedExpiration(p.expiresAt, now) &&
      this.hasValidPublication(p) &&
      this.isThemeAvailable(p) &&
      p.theme.price.isZero();
    return {
      projectId: p.id,
      slug: p.slug,
      status,
      publishedAt: p.publishedAt,
      expiresAt: p.expiresAt,
      remainingDays:
        p.expiresAt === null
          ? null
          : Math.max(
              0,
              Math.ceil((p.expiresAt.getTime() - now.getTime()) / DAY_MS),
            ),
      isExpired: status === ProjectStatus.EXPIRED,
      canRenew: renewable,
      renewalDays: PROJECT_LIFETIME_DAYS,
    };
  }

  async getLifecycle(userId: string, projectId: string) {
    this.assertIdentity(userId, projectId);
    return this.metadata(
      await this.readOwned(this.prisma, userId, projectId),
      new Date(),
    );
  }

  /** Fixed-duration owner-only renewal; never auto-publish or accept client expiry. */
  async renew(userId: string, projectId: string) {
    this.assertIdentity(userId, projectId);
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const project = await this.readOwned(tx, userId, projectId);
          const now = new Date();
          if (
            effectiveProjectStatus(project, now) !== ProjectStatus.EXPIRED ||
            !hasReachedExpiration(project.expiresAt, now)
          ) {
            throw new ConflictException('Chỉ được gia hạn thiệp đã hết hạn');
          }
          if (
            !this.hasValidPublication(project) ||
            !this.isThemeAvailable(project)
          ) {
            throw new ConflictException(
              'Thiệp hoặc theme không khả dụng để gia hạn',
            );
          }
          if (!project.theme.price.isZero()) {
            throw new ForbiddenException(
              'Theme trả phí chưa được cấp quyền gia hạn',
            );
          }

          const expiresAt = calculateProjectExpiration(now);
          const result = await tx.project.updateMany({
            where: {
              id: projectId,
              userId,
              status: project.status,
              updatedAt: project.updatedAt,
              slug: project.slug,
              publishedAt: project.publishedAt,
              themeVersionId: project.themeVersionId,
              expiresAt: { equals: project.expiresAt, lte: now },
            },
            data: { status: ProjectStatus.UNPUBLISHED, expiresAt },
          });
          if (result.count !== 1) {
            throw new ConflictException('Thiệp đã thay đổi, vui lòng tải lại');
          }
          // Slug, first publication, content and pinned version remain unchanged.
          return {
            message: 'Gia hạn thành công. Vui lòng xuất bản lại thiệp.',
            project: this.metadata(
              { ...project, status: ProjectStatus.UNPUBLISHED, expiresAt },
              now,
            ),
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      return handlePrismaError(error, {
        duplicate: 'Dữ liệu thiệp bị trùng lặp',
        notFound: 'Không tìm thấy thiệp',
        foreignKey: 'Dữ liệu liên kết của thiệp không khả dụng',
      });
    }
  }

  /** Internal only; never register as a public or owner HTTP action. */
  async expireDueProjects(now = new Date()): Promise<number> {
    const result = await this.prisma.project.updateMany({
      where: dueProjectFilter(now),
      data: { status: ProjectStatus.EXPIRED },
    });
    return result.count;
  }
}
