import {
  BadRequestException,
  ConflictException,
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
import {
  validateThemeSchema,
  validateThemeStyles,
} from '../themes/utils/theme-schema.util';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { QueryProjectsDto } from './dto/query-projects.dto';
import {
  projectDetailSelect,
  projectListSelect,
} from './constants/project-select.constant';
import type { ProjectDetail } from './constants/project-select.constant';
import {
  getDefaultProjectData,
  validateProjectData,
} from './utils/project-data.util';

import {
  activeWindowFilter,
  effectiveProjectStatus,
  effectiveStatusFilter,
  withEffectiveProjectStatus,
} from './utils/project-expiration.util';

const EDITABLE_STATUSES: ProjectStatus[] = [
  ProjectStatus.DRAFT,
  ProjectStatus.UNPUBLISHED,
];

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  private assertOwner(userId: string): void {
    // Never issue an owner-filtered Prisma query with undefined userId.
    if (typeof userId !== 'string' || !userId.trim()) {
      throw new UnauthorizedException('Bạn chưa đăng nhập');
    }
  }

  private assertId(value: string, label: string): void {
    if (
      typeof value !== 'string' ||
      !value.trim() ||
      value !== value.trim() ||
      value.length > 128 ||
      value.includes('\u0000')
    ) {
      throw new BadRequestException(`${label} không hợp lệ`);
    }
  }

  /** Defense in depth: the HTTP ValidationPipe also rejects unknown fields. */
  private assertAllowedFields(
    value: unknown,
    allowed: readonly string[],
  ): void {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new BadRequestException('Dữ liệu yêu cầu không hợp lệ');
    }
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string' || !allowed.includes(key)) {
        throw new BadRequestException('Yêu cầu chứa trường không được phép');
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
        throw new BadRequestException('Dữ liệu yêu cầu không hợp lệ');
      }
    }
  }

  private normalizeName(name: unknown): string {
    if (typeof name !== 'string') {
      throw new BadRequestException('Tên thiệp không hợp lệ');
    }
    const normalized = name.trim();
    if (
      normalized.length < 2 ||
      normalized.length > 150 ||
      normalized.includes('\u0000')
    ) {
      throw new BadRequestException(
        'Tên thiệp phải có từ 2 đến 150 ký tự hợp lệ',
      );
    }
    return normalized;
  }

  private async findOwnedProject(
    userId: string,
    projectId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<ProjectDetail> {
    const project = await db.project.findFirst({
      where: { id: projectId, userId },
      select: projectDetailSelect,
    });
    if (!project) {
      // Identical response for a missing project and one owned by another user.
      throw new NotFoundException('Không tìm thấy thiệp');
    }
    if (
      project.themeVersion?.id !== project.themeVersionId ||
      project.themeVersion?.themeId !== project.themeId ||
      !project.themeVersion.isPublished
    ) {
      throw new ConflictException('Dữ liệu phiên bản thiệp không nhất quán');
    }
    return withEffectiveProjectStatus(project, new Date());
  }

  /**
   * POST /projects
   * Allows a private draft for both free and paid themes.
   * Creating a draft does NOT grant an entitlement or allow publishing.
   */
  async create(userId: string, dto: CreateProjectDto): Promise<ProjectDetail> {
    this.assertOwner(userId);
    this.assertAllowedFields(dto, ['themeId', 'name']);
    this.assertId(dto.themeId, 'Theme ID');
    const name = this.normalizeName(dto.name);

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const theme = await tx.theme.findFirst({
            where: {
              id: dto.themeId,
              deletedAt: null,
              status: ThemeStatus.PUBLISHED,
              category: {
                is: { status: CategoryStatus.ACTIVE, deletedAt: null },
              },
              currentVersionId: { not: null },
              currentVersion: { is: { isPublished: true } },
            },
            select: {
              id: true,
              currentVersionId: true,
              currentVersion: {
                select: {
                  id: true,
                  themeId: true,
                  isPublished: true,
                  schema: true,
                  styles: true,
                },
              },
            },
          });

          const version = theme?.currentVersion;
          if (
            !theme ||
            !version ||
            theme.currentVersionId !== version.id ||
            version.themeId !== theme.id ||
            !version.isPublished
          ) {
            throw new NotFoundException(
              'Không tìm thấy theme hoặc theme không khả dụng',
            );
          }

          let data: Prisma.InputJsonObject;
          try {
            validateThemeSchema(version.schema);
            validateThemeStyles(version.styles);
            data = getDefaultProjectData(version.schema);
          } catch (error) {
            if (error instanceof BadRequestException) {
              // Invalid persisted version is not a customer input error.
              throw new ConflictException(
                'Phiên bản theme chưa có dữ liệu hợp lệ',
              );
            }
            throw error;
          }

          return tx.project.create({
            data: {
              userId,
              themeId: theme.id,
              themeVersionId: version.id,
              name,
              data,
              status: ProjectStatus.DRAFT,
              slug: null,
              publishedAt: null,
              expiresAt: null,
            },
            select: projectDetailSelect,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      return handlePrismaError(error, {
        duplicate: 'Dữ liệu thiệp bị trùng lặp',
        notFound: 'Không tìm thấy người dùng hoặc theme',
        foreignKey: 'Người dùng hoặc phiên bản theme không còn khả dụng',
      });
    }
  }

  /**
   * GET /projects/me
   */
  async findAllMine(userId: string, query: QueryProjectsDto) {
    this.assertOwner(userId);
    this.assertAllowedFields(query, [
      'page',
      'limit',
      'search',
      'status',
      'themeId',
    ]);
    const { page = 1, limit = 10, search, status, themeId } = query;

    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > 100_000 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 100
    ) {
      throw new BadRequestException('Thông số phân trang không hợp lệ');
    }
    if (
      status !== undefined &&
      !Object.values(ProjectStatus).includes(status)
    ) {
      throw new BadRequestException('Trạng thái thiệp không hợp lệ');
    }
    if (themeId !== undefined) this.assertId(themeId, 'Theme ID');
    if (
      search !== undefined &&
      (typeof search !== 'string' ||
        search.length > 150 ||
        search.includes('\u0000'))
    ) {
      throw new BadRequestException('Từ khóa tìm kiếm không hợp lệ');
    }
    const keyword = search?.trim();

    const now = new Date();
    const where: Prisma.ProjectWhereInput = {
      userId,
      ...(status !== undefined && {
        AND: [effectiveStatusFilter(status, now)],
      }),
      ...(themeId !== undefined && { themeId }),
      ...(keyword && {
        OR: [
          { name: { contains: keyword, mode: 'insensitive' } },
          { slug: { contains: keyword, mode: 'insensitive' } },
        ],
      }),
    };

    const [items, total] = await this.prisma.$transaction(
      [
        this.prisma.project.findMany({
          where,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
          select: projectListSelect,
        }),
        this.prisma.project.count({ where }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    return {
      items: items.map((item) => withEffectiveProjectStatus(item, now)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasNextPage: page * limit < total,
        hasPreviousPage: page > 1,
      },
    };
  }

  /**
   * GET /projects/:id
   */
  async findOne(userId: string, projectId: string): Promise<ProjectDetail> {
    this.assertOwner(userId);
    this.assertId(projectId, 'Project ID');
    return this.findOwnedProject(userId, projectId);
  }

  /**
   * PATCH /projects/:id
   * Only name and a full replacement of data are accepted.
   */
  async update(
    userId: string,
    projectId: string,
    dto: UpdateProjectDto,
  ): Promise<ProjectDetail> {
    this.assertOwner(userId);
    this.assertId(projectId, 'Project ID');

    this.assertAllowedFields(dto, ['name', 'data']);
    const data: Prisma.ProjectUpdateManyMutationInput = {};
    if (dto.name !== undefined) data.name = this.normalizeName(dto.name);
    if (dto.data !== undefined) data.data = validateProjectData(dto.data);

    if (Object.keys(data).length === 0) {
      throw new BadRequestException('Không có dữ liệu cần cập nhật');
    }

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const project = await tx.project.findFirst({
            where: { id: projectId, userId },
            select: { id: true, status: true, expiresAt: true },
          });
          if (!project) throw new NotFoundException('Không tìm thấy thiệp');
          if (
            !EDITABLE_STATUSES.includes(
              effectiveProjectStatus(project, new Date()),
            )
          ) {
            throw new ConflictException(
              'Chỉ có thể sửa thiệp nháp hoặc thiệp đã ngừng xuất bản',
            );
          }

          // Owner and status are checked again in the actual write.
          const result = await tx.project.updateMany({
            where: {
              id: projectId,
              userId,
              status: { in: EDITABLE_STATUSES },
              ...activeWindowFilter(new Date()),
            },
            data,
          });

          if (result.count !== 1) {
            throw new ConflictException('Thiệp đã thay đổi, vui lòng thử lại');
          }
          return this.findOwnedProject(userId, projectId, tx);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      return handlePrismaError(error, {
        duplicate: 'Dữ liệu thiệp bị trùng lặp',
        notFound: 'Không tìm thấy thiệp',
        foreignKey: 'Thiệp đang có dữ liệu liên kết',
      });
    }
  }

  /**
   * DELETE /projects/:id
   * Project has no deletedAt column. Only pristine drafts may be hard-deleted.
   * Keep all published/previously published projects and paid/guest references.
   */
  async remove(
    userId: string,
    projectId: string,
  ): Promise<{ message: string }> {
    this.assertOwner(userId);
    this.assertId(projectId, 'Project ID');

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const project = await tx.project.findFirst({
            where: { id: projectId, userId },
            select: {
              id: true,
              status: true,
              publishedAt: true,
              _count: { select: { guests: true, orderItems: true } },
            },
          });

          if (!project) throw new NotFoundException('Không tìm thấy thiệp');
          if (
            project.status !== ProjectStatus.DRAFT ||
            project.publishedAt !== null
          ) {
            throw new ConflictException(
              'Chỉ được xóa thiệp nháp chưa từng xuất bản',
            );
          }
          if (project._count.guests > 0 || project._count.orderItems > 0) {
            throw new ConflictException(
              'Thiệp đang có khách mời hoặc đơn hàng liên kết',
            );
          }

          const result = await tx.project.deleteMany({
            where: {
              id: projectId,
              userId,
              status: ProjectStatus.DRAFT,
              publishedAt: null,
              guests: { none: {} },
              orderItems: { none: {} },
            },
          });

          if (result.count !== 1) {
            throw new ConflictException('Thiệp đã thay đổi, vui lòng tải lại');
          }

          return { message: 'Xóa thiệp thành công' };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      return handlePrismaError(error, {
        duplicate: 'Dữ liệu thiệp bị trùng lặp',
        notFound: 'Không tìm thấy thiệp',
        foreignKey: 'Thiệp đang có dữ liệu liên kết',
      });
    }
  }
}
