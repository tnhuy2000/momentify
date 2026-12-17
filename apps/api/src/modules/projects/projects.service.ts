import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';

import {
  Prisma,
  ProjectStatus,
  ThemeStatus,
  CategoryStatus,
} from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';

import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { QueryProjectsDto } from './dto/query-projects.dto';

import {
  projectListSelect,
  projectDetailSelect,
} from './constants/project-select.constant';

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}
  private async findOwnedProject(userId: string, projectId: string) {
    const project = await this.prisma.project.findFirst({
      where: {
        id: projectId,
        userId,
      },
      select: projectDetailSelect,
    });

    if (!project) {
      throw new NotFoundException('Không tìm thấy dự án');
    }

    return project;
  }
  private getDefaultProjectData(
    schema: Prisma.JsonValue,
  ): Prisma.InputJsonObject {
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
      return {};
    }

    const defaultData = schema.defaultData;

    if (defaultData === undefined) {
      return {};
    }

    if (
      !defaultData ||
      typeof defaultData !== 'object' ||
      Array.isArray(defaultData)
    ) {
      throw new BadRequestException(
        'Cấu hình nội dung mặc định của theme không hợp lệ',
      );
    }

    return defaultData;
  }
  async create(userId: string, dto: CreateProjectDto) {
    return this.prisma.$transaction(async (tx) => {
      const theme = await tx.theme.findFirst({
        where: {
          id: dto.themeId,
          status: ThemeStatus.PUBLISHED,
          deletedAt: null,

          category: {
            status: CategoryStatus.ACTIVE,
            deletedAt: null,
          },
        },

        select: {
          id: true,
          currentVersionId: true,

          currentVersion: {
            select: {
              id: true,
              themeId: true,
              schema: true,
              isPublished: true,
            },
          },
        },
      });

      if (!theme) {
        throw new NotFoundException(
          'Không tìm thấy theme hoặc theme không khả dụng',
        );
      }

      const version = theme.currentVersion;

      if (!version || !version.isPublished || version.themeId !== theme.id) {
        throw new BadRequestException(
          'Theme chưa có phiên bản hợp lệ để sử dụng',
        );
      }

      const defaultData = this.getDefaultProjectData(version.schema);

      return tx.project.create({
        data: {
          userId,
          themeId: theme.id,
          themeVersionId: version.id,

          name: dto.name.trim(),

          status: ProjectStatus.DRAFT,

          data: defaultData,
        },

        select: projectDetailSelect,
      });
    });
  }
  async findAllMine(userId: string, query: QueryProjectsDto) {
    const { page = 1, limit = 10, search, status, themeId } = query;

    const skip = (page - 1) * limit;

    const where: Prisma.ProjectWhereInput = {
      userId,

      ...(status && {
        status,
      }),

      ...(themeId && {
        themeId,
      }),

      ...(search?.trim() && {
        name: {
          contains: search.trim(),
          mode: 'insensitive',
        },
      }),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.project.findMany({
        where,
        skip,
        take: limit,

        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],

        select: projectListSelect,
      }),

      this.prisma.project.count({
        where,
      }),
    ]);

    return {
      items,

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
  async findOne(userId: string, projectId: string) {
    return this.findOwnedProject(userId, projectId);
  }
  async update(userId: string, projectId: string, dto: UpdateProjectDto) {
    if (dto.name === undefined && dto.data === undefined) {
      throw new BadRequestException('Không có dữ liệu cần cập nhật');
    }

    const updateData: Prisma.ProjectUpdateInput = {};

    if (dto.name !== undefined) {
      if (typeof dto.name !== 'string' || dto.name.trim().length < 2) {
        throw new BadRequestException('Tên dự án phải có ít nhất 2 ký tự');
      }

      updateData.name = dto.name.trim();
    }

    if (dto.data !== undefined) {
      if (
        !dto.data ||
        typeof dto.data !== 'object' ||
        Array.isArray(dto.data)
      ) {
        throw new BadRequestException('Nội dung dự án không hợp lệ');
      }

      updateData.data = dto.data as Prisma.InputJsonObject;
    }

    try {
      return await this.prisma.project.update({
        where: {
          id: projectId,
          userId,
        },

        data: updateData,

        select: projectDetailSelect,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('Không tìm thấy dự án');
      }

      throw error;
    }
  }
  async remove(userId: string, projectId: string) {
    return this.prisma.$transaction(async (tx) => {
      const project = await tx.project.findFirst({
        where: {
          id: projectId,
          userId,
        },

        select: {
          id: true,
          status: true,

          _count: {
            select: {
              orderItems: true,
              guests: true,
            },
          },
        },
      });

      if (!project) {
        throw new NotFoundException('Không tìm thấy dự án');
      }

      if (project.status === ProjectStatus.PUBLISHED) {
        throw new ConflictException(
          'Vui lòng ngừng xuất bản trước khi xóa dự án',
        );
      }

      if (project._count.orderItems > 0) {
        throw new ConflictException(
          'Không thể xóa dự án đã phát sinh đơn hàng',
        );
      }

      if (project._count.guests > 0) {
        throw new ConflictException('Không thể xóa dự án đã có khách mời');
      }

      const result = await tx.project.deleteMany({
        where: {
          id: projectId,
          userId,

          status: {
            not: ProjectStatus.PUBLISHED,
          },

          orderItems: {
            none: {},
          },

          guests: {
            none: {},
          },
        },
      });

      if (result.count !== 1) {
        throw new ConflictException('Dự án đã thay đổi, vui lòng thử lại');
      }

      return {
        message: 'Xóa dự án thành công',
      };
    });
  }
}
