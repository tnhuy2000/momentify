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
import { randomBytes } from 'node:crypto';

import { handlePrismaError } from '../../common/utils/prisma-error.util';
import { PrismaService } from '../../database/prisma.service';
import {
  validateThemeSchema,
  validateThemeStyles,
} from '../themes/utils/theme-schema.util';
import { projectListSelect } from './constants/project-select.constant';
import type { ProjectListItem } from './constants/project-select.constant';
import { validateProjectData } from './utils/project-data.util';
import {
  calculateProjectExpiration,
  activeWindowFilter,
  hasReachedExpiration,
  withEffectiveProjectStatus,
} from './utils/project-expiration.util';
import { isStoredProjectSlug } from './utils/project-slug.util';

/**
 * Internal select: never return this object directly to the client.
 * Use the pinned themeVersion relation, not theme.currentVersion.
 */
const publishContextSelect = {
  id: true,
  themeId: true,
  themeVersionId: true,
  status: true,
  slug: true,
  publishedAt: true,
  expiresAt: true,
  updatedAt: true,
  data: true,
  theme: {
    select: {
      price: true,
      status: true,
      deletedAt: true,
      category: {
        select: { status: true, deletedAt: true },
      },
    },
  },
  themeVersion: {
    select: {
      id: true,
      themeId: true,
      isPublished: true,
      schema: true,
      styles: true,
    },
  },
} satisfies Prisma.ProjectSelect;

type PublishContext = Prisma.ProjectGetPayload<{
  select: typeof publishContextSelect;
}>;

export type ProjectPublicationResult = {
  message: string;
  project: ProjectListItem;
};

@Injectable()
export class ProjectPublicationService {
  constructor(private readonly prisma: PrismaService) {}

  private assertIdentity(userId: string, projectId: string): void {
    if (typeof userId !== 'string' || !userId.trim()) {
      throw new UnauthorizedException('Bạn chưa đăng nhập');
    }

    if (
      typeof projectId !== 'string' ||
      !projectId.trim() ||
      projectId !== projectId.trim() ||
      projectId.length > 128 ||
      projectId.includes('\u0000')
    ) {
      throw new BadRequestException('Project ID không hợp lệ');
    }
  }

  private async readMetadata(
    tx: Prisma.TransactionClient,
    userId: string,
    projectId: string,
  ): Promise<ProjectListItem> {
    const project = await tx.project.findFirst({
      where: { id: projectId, userId },
      select: projectListSelect,
    });
    if (!project) throw new NotFoundException('Không tìm thấy thiệp');
    return withEffectiveProjectStatus(project, new Date());
  }

  private assertNotExpired(
    project: Pick<PublishContext, 'status' | 'expiresAt'>,
    now: Date,
  ): void {
    if (
      project.status === ProjectStatus.EXPIRED ||
      hasReachedExpiration(project.expiresAt, now)
    ) {
      throw new ConflictException('Thiệp đã hết hạn');
    }
  }

  private assertValidPinnedVersion(project: PublishContext): void {
    if (
      !project.themeVersion ||
      project.themeVersion.id !== project.themeVersionId ||
      project.themeVersion.themeId !== project.themeId ||
      !project.themeVersion.isPublished
    ) {
      throw new ConflictException('Phiên bản của thiệp không hợp lệ');
    }
  }

  private isSafeSlug(slug: string): boolean {
    return isStoredProjectSlug(slug);
  }

  private assertPreviousPublication(project: PublishContext): void {
    if (
      !project.slug ||
      !this.isSafeSlug(project.slug) ||
      !project.publishedAt
    ) {
      throw new ConflictException('Dữ liệu xuất bản trước đó không nhất quán');
    }
  }

  private assertThemeAvailable(project: PublishContext): void {
    const theme = project.theme;
    if (
      theme.status !== ThemeStatus.PUBLISHED ||
      theme.deletedAt !== null ||
      theme.category.status !== CategoryStatus.ACTIVE ||
      theme.category.deletedAt !== null
    ) {
      throw new ConflictException(
        'Theme hiện không khả dụng để xuất bản thiệp',
      );
    }
  }

  /**
   * MVP entitlement policy.
   * Replace this with a server-side order/license check in Milestone 3.11.
   * The database price is authoritative; no client-supplied price or role bypass.
   */
  private assertCanPublish(project: PublishContext): void {
    if (!project.theme.price.isZero()) {
      throw new ForbiddenException(
        'Theme trả phí chưa được cấp quyền xuất bản',
      );
    }
  }

  private validateSavedContent(project: PublishContext): void {
    try {
      validateThemeSchema(project.themeVersion.schema);
      validateThemeStyles(project.themeVersion.styles);
      validateProjectData(project.data);
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw new ConflictException(
          'Dữ liệu thiệp hoặc phiên bản không hợp lệ, vui lòng kiểm tra lại',
        );
      }
      throw error;
    }
  }

  /**
   * An opaque, 128-bit random slug. The database UNIQUE constraint is the
   * final arbiter of uniqueness. It is NOT an authorization credential.
   * Custom slug policies and handling of public URLs belong to 3.8.4.
   */
  private createSlug(): string {
    return `inv-${randomBytes(16).toString('hex')}`;
  }

  /**
   * POST /projects/:id/publish — owner only.
   * Repeated calls on an already published valid project do not change it.
   * A previously unpublished project keeps its original slug and publishedAt.
   */
  async publish(
    userId: string,
    projectId: string,
  ): Promise<ProjectPublicationResult> {
    this.assertIdentity(userId, projectId);

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const project = await tx.project.findFirst({
            where: { id: projectId, userId },
            select: publishContextSelect,
          });
          if (!project) throw new NotFoundException('Không tìm thấy thiệp');

          const now = new Date();
          this.assertNotExpired(project, now);
          this.assertValidPinnedVersion(project);

          if (project.status === ProjectStatus.PUBLISHED) {
            this.assertPreviousPublication(project);
            // This is not a new publication or entitlement grant.
            // Existing valid publications are not revoked by a theme price/status change.
            this.validateSavedContent(project);
            return {
              message: 'Thiệp đã được xuất bản',
              project: await this.readMetadata(tx, userId, projectId),
            };
          }

          if (
            project.status !== ProjectStatus.DRAFT &&
            project.status !== ProjectStatus.UNPUBLISHED
          ) {
            throw new ConflictException(
              'Trạng thái thiệp không cho phép xuất bản',
            );
          }

          if (project.status === ProjectStatus.UNPUBLISHED) {
            this.assertPreviousPublication(project);
          } else if (project.publishedAt !== null) {
            throw new ConflictException('Dữ liệu bản nháp không nhất quán');
          }
          if (project.slug !== null && !this.isSafeSlug(project.slug)) {
            throw new ConflictException('Đường dẫn hiện tại không hợp lệ');
          }

          // Both first publication and republish must pass the current MVP policy.
          this.assertThemeAvailable(project);
          this.assertCanPublish(project);
          this.validateSavedContent(project);

          const slug = project.slug ?? this.createSlug();
          const publishTime = new Date();
          this.assertNotExpired(project, publishTime);

          const result = await tx.project.updateMany({
            where: {
              id: projectId,
              userId,
              status: project.status,
              themeVersionId: project.themeVersionId,
              updatedAt: project.updatedAt,
              slug: project.slug,
              publishedAt: project.publishedAt,
              OR: [{ expiresAt: null }, { expiresAt: { gt: publishTime } }],
            },
            data: {
              status: ProjectStatus.PUBLISHED,
              slug,
              publishedAt: project.publishedAt ?? publishTime,
              expiresAt:
                project.publishedAt === null
                  ? calculateProjectExpiration(publishTime)
                  : project.expiresAt,
            },
          });

          if (result.count !== 1) {
            throw new ConflictException(
              'Thiệp đã thay đổi, vui lòng tải lại và thử lại',
            );
          }

          return {
            message: 'Xuất bản thiệp thành công',
            project: await this.readMetadata(tx, userId, projectId),
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      return handlePrismaError(error, {
        duplicate: 'Không thể tạo đường dẫn duy nhất, vui lòng thử lại',
        notFound: 'Không tìm thấy thiệp',
        foreignKey: 'Dữ liệu liên kết của thiệp không còn khả dụng',
      });
    }
  }

  /**
   * POST /projects/:id/unpublish — owner only.
   * It must remain possible to hide a live project even if its theme was
   * archived, its price changed, or its content failed later validation.
   * Keep slug, publishedAt, expiresAt, owner, version, and content unchanged.
   */
  async unpublish(
    userId: string,
    projectId: string,
  ): Promise<ProjectPublicationResult> {
    this.assertIdentity(userId, projectId);

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const project = await tx.project.findFirst({
            where: { id: projectId, userId },
            select: {
              id: true,
              status: true,
              updatedAt: true,
              expiresAt: true,
            },
          });
          if (!project) throw new NotFoundException('Không tìm thấy thiệp');

          const now = new Date();
          this.assertNotExpired(project, now);

          if (project.status === ProjectStatus.UNPUBLISHED) {
            return {
              message: 'Thiệp đã ngừng xuất bản',
              project: await this.readMetadata(tx, userId, projectId),
            };
          }

          if (project.status !== ProjectStatus.PUBLISHED) {
            throw new ConflictException(
              'Chỉ có thể ngừng xuất bản thiệp đang xuất bản',
            );
          }

          const result = await tx.project.updateMany({
            where: {
              id: projectId,
              userId,
              status: ProjectStatus.PUBLISHED,
              updatedAt: project.updatedAt,
              ...activeWindowFilter(new Date()),
            },
            data: { status: ProjectStatus.UNPUBLISHED },
          });

          if (result.count !== 1) {
            throw new ConflictException(
              'Thiệp đã thay đổi, vui lòng tải lại và thử lại',
            );
          }

          return {
            message: 'Ngừng xuất bản thiệp thành công',
            project: await this.readMetadata(tx, userId, projectId),
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      return handlePrismaError(error, {
        duplicate: 'Dữ liệu thiệp bị trùng lặp',
        notFound: 'Không tìm thấy thiệp',
        foreignKey: 'Dữ liệu liên kết của thiệp không còn khả dụng',
      });
    }
  }
}
