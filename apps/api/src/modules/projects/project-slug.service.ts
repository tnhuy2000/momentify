import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, ProjectStatus } from '@prisma/client';

import { handlePrismaError } from '../../common/utils/prisma-error.util';
import { PrismaService } from '../../database/prisma.service';
import {
  buildProjectPublicUrl,
  isStoredProjectSlug,
  normalizeProjectSlug,
} from './utils/project-slug.util';

import { effectiveProjectStatus } from './utils/project-expiration.util';

const slugContextSelect = {
  id: true,
  themeId: true,
  themeVersionId: true,
  slug: true,
  status: true,
  publishedAt: true,
  expiresAt: true,
  updatedAt: true,
  themeVersion: { select: { id: true, themeId: true, isPublished: true } },
} satisfies Prisma.ProjectSelect;

type SlugContext = Prisma.ProjectGetPayload<{
  select: typeof slugContextSelect;
}>;

@Injectable()
export class ProjectSlugService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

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

  private async readOwnedProject(
    tx: Prisma.TransactionClient,
    userId: string,
    projectId: string,
  ): Promise<SlugContext> {
    const project = await tx.project.findFirst({
      where: { id: projectId, userId },
      select: slugContextSelect,
    });

    if (!project) throw new NotFoundException('Không tìm thấy thiệp');
    return project;
  }

  private canChangeSlug(project: SlugContext): boolean {
    return (
      project.status === ProjectStatus.DRAFT && project.publishedAt === null
    );
  }

  private assertCanChangeSlug(project: SlugContext): void {
    if (!this.canChangeSlug(project)) {
      throw new ConflictException(
        'Chỉ được đổi đường dẫn của thiệp nháp chưa từng xuất bản',
      );
    }
  }

  async checkAvailability(userId: string, projectId: string, rawSlug: string) {
    this.assertIdentity(userId, projectId);
    const slug = normalizeProjectSlug(rawSlug);

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const project = await this.readOwnedProject(tx, userId, projectId);
          this.assertCanChangeSlug(project);

          const existing = await tx.project.findUnique({
            where: { slug },
            select: { id: true },
          });

          return {
            slug,
            available: !existing || existing.id === project.id,
            isCurrent: project.slug === slug,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    } catch (error) {
      return handlePrismaError(error, {
        duplicate: 'Đường dẫn đã được sử dụng',
        notFound: 'Không tìm thấy thiệp',
        foreignKey: 'Dữ liệu liên kết của thiệp không hợp lệ',
      });
    }
  }

  async updateSlug(userId: string, projectId: string, rawSlug: string) {
    this.assertIdentity(userId, projectId);
    const slug = normalizeProjectSlug(rawSlug);

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const project = await this.readOwnedProject(tx, userId, projectId);
          this.assertCanChangeSlug(project);

          if (project.slug !== slug) {
            const existing = await tx.project.findUnique({
              where: { slug },
              select: { id: true },
            });
            if (existing && existing.id !== project.id) {
              throw new ConflictException('Đường dẫn đã được sử dụng');
            }

            // Compare-and-set prevents a concurrent publish or rename from
            // being overwritten. The unique DB constraint handles collisions.
            const result = await tx.project.updateMany({
              where: {
                id: projectId,
                userId,
                status: ProjectStatus.DRAFT,
                publishedAt: null,
                slug: project.slug,
                updatedAt: project.updatedAt,
              },
              data: { slug },
            });

            if (result.count !== 1) {
              throw new ConflictException(
                'Thiệp đã thay đổi, vui lòng tải lại',
              );
            }
          }

          return {
            message: 'Lưu đường dẫn thành công',
            projectId: project.id,
            slug,
            status: project.status,
            canChangeSlug: true,
            publicUrl: null,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      return handlePrismaError(error, {
        duplicate: 'Đường dẫn đã được sử dụng',
        notFound: 'Không tìm thấy thiệp',
        foreignKey: 'Dữ liệu liên kết của thiệp không hợp lệ',
      });
    }
  }

  async getPublicUrl(userId: string, projectId: string) {
    this.assertIdentity(userId, projectId);

    const project = await this.readOwnedProject(this.prisma, userId, projectId);
    const slug = project.slug;
    const now = new Date();
    const status = effectiveProjectStatus(project, now);
    const isLive =
      status === ProjectStatus.PUBLISHED &&
      project.publishedAt !== null &&
      project.themeVersion?.id === project.themeVersionId &&
      project.themeVersion?.themeId === project.themeId &&
      project.themeVersion?.isPublished === true &&
      isStoredProjectSlug(slug);

    return {
      projectId: project.id,
      slug,
      status,
      canChangeSlug: this.canChangeSlug(project),
      publicUrl: isLive
        ? buildProjectPublicUrl(
            this.config.get<string>('PUBLIC_INVITATION_ORIGIN'),
            slug,
            this.config.get<string>('NODE_ENV'),
          )
        : null,
      publishedAt: project.publishedAt,
      expiresAt: project.expiresAt,
    };
  }
}
