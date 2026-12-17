import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';

import { Prisma, ThemeStatus } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';

import { CreateThemeVersionDto } from './dto/create-theme-version.dto';
import { UpdateThemeVersionDto } from './dto/update-theme-version.dto';

import {
  themeVersionListSelect,
  themeVersionSelect,
} from './constants/theme-select.constant';

@Injectable()
export class ThemeVersionsService {
  constructor(private readonly prisma: PrismaService) {}

  // ============================================================
  // PRIVATE HELPERS
  // ============================================================

  /**
   * Kiểm tra Theme tồn tại và chưa bị soft delete.
   */
  private async findExistingTheme(
    themeId: string,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const theme = await db.theme.findFirst({
      where: {
        id: themeId,
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        status: true,
        currentVersionId: true,
      },
    });

    if (!theme) {
      throw new NotFoundException('Không tìm thấy theme');
    }

    return theme;
  }

  /**
   * Kiểm tra version thuộc đúng theme.
   */
  private async findExistingVersion(
    themeId: string,
    versionId: string,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const version = await db.themeVersion.findFirst({
      where: {
        id: versionId,
        themeId,
        theme: {
          deletedAt: null,
        },
      },

      select: themeVersionSelect,
    });

    if (!version) {
      throw new NotFoundException('Không tìm thấy phiên bản của theme');
    }

    return version;
  }

  /**
   * Kiểm tra version có thể chỉnh sửa hoặc xóa.
   */
  private validateMutableVersion(version: {
    isPublished: boolean;
    _count: {
      projects: number;
      currentFor: number;
    };
  }) {
    if (version.isPublished) {
      throw new ConflictException(
        'Không thể chỉnh sửa hoặc xóa phiên bản đã xuất bản',
      );
    }

    if (version._count.currentFor > 0) {
      throw new ConflictException(
        'Không thể chỉnh sửa hoặc xóa phiên bản hiện tại của theme',
      );
    }

    if (version._count.projects > 0) {
      throw new ConflictException(
        'Phiên bản đang được sử dụng bởi dự án của khách hàng',
      );
    }
  }

  /**
   * Kiểm tra giá trị là JSON object.
   */
  private isJsonObject(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  /**
   * Kiểm tra cấu trúc schema cơ bản.
   *
   * Validation chi tiết theo từng loại section
   * sẽ được triển khai trong Theme Engine.
   */
  private validateSchema(schema: unknown): Prisma.InputJsonObject {
    if (!this.isJsonObject(schema)) {
      throw new BadRequestException('Schema phải là một JSON object');
    }

    const schemaVersion = schema.schemaVersion;

    if (
      typeof schemaVersion !== 'number' ||
      !Number.isInteger(schemaVersion) ||
      schemaVersion < 1
    ) {
      throw new BadRequestException(
        'schemaVersion phải là số nguyên lớn hơn 0',
      );
    }

    if (!Array.isArray(schema.sections)) {
      throw new BadRequestException('Schema phải có danh sách sections');
    }

    if (!this.isJsonObject(schema.defaultData)) {
      throw new BadRequestException(
        'Schema phải có defaultData là một JSON object',
      );
    }

    const sectionIds = new Set<string>();

    for (const section of schema.sections) {
      if (!this.isJsonObject(section)) {
        throw new BadRequestException('Section phải là một JSON object');
      }

      if (typeof section.id !== 'string' || section.id.trim().length === 0) {
        throw new BadRequestException('Section phải có id hợp lệ');
      }

      if (
        typeof section.type !== 'string' ||
        section.type.trim().length === 0
      ) {
        throw new BadRequestException('Section phải có type hợp lệ');
      }

      const sectionId = section.id.trim();

      if (sectionIds.has(sectionId)) {
        throw new BadRequestException(`Section ID bị trùng lặp: ${sectionId}`);
      }

      sectionIds.add(sectionId);
    }

    return schema as Prisma.InputJsonObject;
  }

  /**
   * Kiểm tra cấu trúc styles.
   */
  private validateStyles(styles: unknown): Prisma.InputJsonObject {
    if (!this.isJsonObject(styles)) {
      throw new BadRequestException('Styles phải là một JSON object');
    }

    return styles as Prisma.InputJsonObject;
  }

  /**
   * Xử lý lỗi Prisma.
   */
  private handlePrismaError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      switch (error.code) {
        case 'P2002':
          throw new ConflictException(
            'Số phiên bản đã tồn tại, vui lòng thử lại',
          );

        case 'P2025':
          throw new NotFoundException('Không tìm thấy theme hoặc phiên bản');

        case 'P2003':
          throw new ConflictException('Phiên bản đang có dữ liệu liên kết');

        case 'P2034':
          throw new ConflictException('Dữ liệu vừa thay đổi, vui lòng thử lại');
      }
    }

    throw error;
  }

  // ============================================================
  // CREATE THEME VERSION
  // ============================================================

  /**
   * Tạo phiên bản mới.
   *
   * POST /themes/:themeId/versions
   */
  async create(themeId: string, dto: CreateThemeVersionDto) {
    const schema = this.validateSchema(dto.schema);

    const styles =
      dto.styles == null ? Prisma.DbNull : this.validateStyles(dto.styles);

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await this.validateWritableTheme(themeId, tx);

          const latestVersion = await tx.themeVersion.findFirst({
            where: {
              themeId,
            },

            orderBy: {
              version: 'desc',
            },

            select: {
              version: true,
            },
          });

          const nextVersion = (latestVersion?.version ?? 0) + 1;

          return tx.themeVersion.create({
            data: {
              themeId,

              version: nextVersion,

              name: dto.name?.trim() || `Version ${nextVersion}`,

              description: dto.description ?? null,

              thumbnail: dto.thumbnail ?? null,

              schema,
              styles,

              isPublished: false,
            },

            select: themeVersionSelect,
          });
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        },
      );
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  // ============================================================
  // GET ALL THEME VERSIONS
  // ============================================================

  /**
   * Lấy danh sách phiên bản của theme.
   *
   * GET /themes/:themeId/versions
   */
  async findAll(themeId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const theme = await this.findExistingTheme(themeId, tx);

        const versions = await tx.themeVersion.findMany({
          where: {
            themeId,
          },

          orderBy: {
            version: 'desc',
          },

          select: themeVersionListSelect,
        });

        const items = versions.map((version) => ({
          ...version,

          isCurrent: version.id === theme.currentVersionId,

          canEdit:
            !version.isPublished &&
            version._count.currentFor === 0 &&
            version._count.projects === 0,

          canDelete:
            !version.isPublished &&
            version._count.currentFor === 0 &&
            version._count.projects === 0,
        }));

        return {
          theme,

          items,

          meta: {
            total: items.length,
          },
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );
  }

  // ============================================================
  // GET THEME VERSION DETAIL
  // ============================================================

  /**
   * Lấy chi tiết một phiên bản.
   *
   * GET /themes/:themeId/versions/:versionId
   */
  async findOne(themeId: string, versionId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const theme = await this.findExistingTheme(themeId, tx);

        const version = await this.findExistingVersion(themeId, versionId, tx);

        const canModify =
          !version.isPublished &&
          version._count.currentFor === 0 &&
          version._count.projects === 0;

        return {
          ...version,

          isCurrent: version.id === theme.currentVersionId,

          canEdit: canModify,
          canDelete: canModify,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );
  }

  // ============================================================
  // UPDATE THEME VERSION
  // ============================================================

  /**
   * Cập nhật phiên bản nháp.
   *
   * PATCH /themes/:themeId/versions/:versionId
   */
  async update(themeId: string, versionId: string, dto: UpdateThemeVersionDto) {
    const data: Prisma.ThemeVersionUpdateManyMutationInput = {};

    // 1. Cập nhật metadata
    if (dto.name !== undefined) {
      data.name = dto.name?.trim() || null;
    }

    if (dto.description !== undefined) {
      data.description = dto.description;
    }

    if (dto.thumbnail !== undefined) {
      data.thumbnail = dto.thumbnail;
    }

    // 2. Cập nhật schema
    if (dto.schema !== undefined) {
      data.schema = this.validateSchema(dto.schema);
    }

    // 3. Cập nhật styles
    if (dto.styles !== undefined) {
      data.styles =
        dto.styles === null ? Prisma.DbNull : this.validateStyles(dto.styles);
    }

    if (Object.keys(data).length === 0) {
      throw new BadRequestException('Không có dữ liệu cần cập nhật');
    }

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const existing = await this.validateWritableTheme(themeId, tx);
          if (existing.status === ThemeStatus.ARCHIVED) {
            throw new ConflictException('Không thể cập nhật theme đã lưu trữ');
          }

          const version = await this.findExistingVersion(
            themeId,
            versionId,
            tx,
          );

          this.validateMutableVersion(version);

          // Kiểm tra lại điều kiện ngay khi ghi.
          const result = await tx.themeVersion.updateMany({
            where: {
              id: versionId,
              themeId,

              isPublished: false,

              currentFor: {
                none: {},
              },

              projects: {
                none: {},
              },

              theme: {
                deletedAt: null,
              },
            },

            data,
          });

          if (result.count !== 1) {
            throw new ConflictException(
              'Phiên bản đã thay đổi, vui lòng thử lại',
            );
          }

          return this.findExistingVersion(themeId, versionId, tx);
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        },
      );
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  // ============================================================
  // DELETE THEME VERSION
  // ============================================================

  /**
   * Xóa phiên bản nháp chưa được sử dụng.
   *
   * DELETE /themes/:themeId/versions/:versionId
   */
  async remove(themeId: string, versionId: string) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await this.validateWritableTheme(themeId, tx);

          const version = await this.findExistingVersion(
            themeId,
            versionId,
            tx,
          );

          this.validateMutableVersion(version);

          const result = await tx.themeVersion.deleteMany({
            where: {
              id: versionId,
              themeId,

              isPublished: false,

              currentFor: {
                none: {},
              },

              projects: {
                none: {},
              },

              theme: {
                deletedAt: null,
              },
            },
          });

          if (result.count !== 1) {
            throw new ConflictException(
              'Phiên bản đã thay đổi, vui lòng thử lại',
            );
          }

          return {
            message: 'Xóa phiên bản thành công',
          };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        },
      );
    } catch (error) {
      this.handlePrismaError(error);
    }
  }
  private async validateWritableTheme(
    themeId: string,
    db: Prisma.TransactionClient,
  ) {
    const theme = await this.findExistingTheme(themeId, db);

    if (theme.status === ThemeStatus.ARCHIVED) {
      throw new ConflictException(
        'Không thể thay đổi phiên bản của theme đã lưu trữ',
      );
    }

    return theme;
  }

  // ============================================================
  // PUBLISH THEME VERSION
  // Milestone 3.7.4
  // ============================================================
}
