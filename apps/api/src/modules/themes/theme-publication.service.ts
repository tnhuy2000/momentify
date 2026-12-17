import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';

import { Prisma, ThemeStatus, CategoryStatus } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';

import {
  themeAdminDetailSelect,
  themeVersionSelect,
} from './constants/theme-select.constant';

@Injectable()
export class ThemePublicationService {
  constructor(private readonly prisma: PrismaService) {}

  // ============================================================
  // PRIVATE HELPERS
  // ============================================================

  private async findExistingTheme(
    themeId: string,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const theme = await db.theme.findFirst({
      where: {
        id: themeId,
        deletedAt: null,
      },

      include: {
        category: true,
        currentVersion: true,
      },
    });

    if (!theme) {
      throw new NotFoundException('Không tìm thấy theme');
    }

    return theme;
  }

  private async findExistingVersion(
    themeId: string,
    versionId: string,
    db: Prisma.TransactionClient,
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

  private validateNotArchived(status: ThemeStatus) {
    if (status === ThemeStatus.ARCHIVED) {
      throw new ConflictException('Theme đã được lưu trữ');
    }
  }

  private validateActiveCategory(category: {
    status: CategoryStatus;
    deletedAt: Date | null;
  }) {
    if (
      category.status !== CategoryStatus.ACTIVE ||
      category.deletedAt !== null
    ) {
      throw new BadRequestException('Danh mục không hoạt động hoặc đã bị xóa');
    }
  }

  private isJsonObject(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  /**
   * Kiểm tra schema trước khi xuất bản.
   */
  private validatePublishableSchema(schema: unknown) {
    if (!this.isJsonObject(schema)) {
      throw new BadRequestException('Schema không hợp lệ');
    }

    const schemaVersion = schema.schemaVersion;

    if (
      typeof schemaVersion !== 'number' ||
      !Number.isInteger(schemaVersion) ||
      schemaVersion < 1
    ) {
      throw new BadRequestException('schemaVersion không hợp lệ');
    }

    if (!Array.isArray(schema.sections) || schema.sections.length === 0) {
      throw new BadRequestException('Phiên bản phải có ít nhất một section');
    }

    if (!this.isJsonObject(schema.defaultData)) {
      throw new BadRequestException('defaultData phải là một JSON object');
    }

    const sectionIds = new Set<string>();

    for (const section of schema.sections) {
      if (!this.isJsonObject(section)) {
        throw new BadRequestException('Section không hợp lệ');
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
  }

  /**
   * Kiểm tra giá bán trước khi xuất bản.
   */
  private validatePricing(
    price: Prisma.Decimal,
    compareAtPrice: Prisma.Decimal | null,
  ) {
    const maxPrice = new Prisma.Decimal(2147483647);

    if (
      price.isNegative() ||
      !price.isInteger() ||
      price.greaterThan(maxPrice)
    ) {
      throw new BadRequestException('Giá bán không hợp lệ');
    }

    if (
      compareAtPrice !== null &&
      (compareAtPrice.lessThan(price) ||
        !compareAtPrice.isInteger() ||
        compareAtPrice.greaterThan(maxPrice))
    ) {
      throw new BadRequestException('Giá niêm yết không hợp lệ');
    }
  }

  private handlePrismaError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      switch (error.code) {
        case 'P2002':
          throw new ConflictException('Dữ liệu bị trùng lặp');

        case 'P2003':
          throw new ConflictException('Dữ liệu liên kết không hợp lệ');

        case 'P2025':
          throw new NotFoundException('Không tìm thấy theme hoặc phiên bản');

        case 'P2034':
          throw new ConflictException('Dữ liệu vừa thay đổi, vui lòng thử lại');
      }
    }

    throw error;
  }

  // ============================================================
  // PUBLISH THEME VERSION
  // ============================================================

  /**
   * Xuất bản version và chọn làm phiên bản hiện tại.
   */
  async publishVersion(themeId: string, versionId: string) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const theme = await this.findExistingTheme(themeId, tx);

          this.validateNotArchived(theme.status);

          const version = await this.findExistingVersion(
            themeId,
            versionId,
            tx,
          );

          // Request lặp lại không tự động
          // chuyển currentVersion về version cũ.
          if (version.isPublished) {
            return {
              message: 'Phiên bản đã được xuất bản',
              version,
              currentVersionId: theme.currentVersionId,
              isCurrent: theme.currentVersionId === versionId,
            };
          }

          this.validatePublishableSchema(version.schema);

          if (theme.status === ThemeStatus.PUBLISHED) {
            this.validateActiveCategory(theme.category);
          }

          // Draft không được có Project
          // hoặc currentFor tham chiếu.
          if (version._count.projects > 0 || version._count.currentFor > 0) {
            throw new ConflictException('Dữ liệu phiên bản không nhất quán');
          }

          const result = await tx.themeVersion.updateMany({
            where: {
              id: versionId,
              themeId,

              isPublished: false,

              projects: {
                none: {},
              },

              currentFor: {
                none: {},
              },

              theme: {
                deletedAt: null,

                status: {
                  not: ThemeStatus.ARCHIVED,
                },
              },
            },

            data: {
              isPublished: true,
            },
          });

          if (result.count !== 1) {
            throw new ConflictException(
              'Phiên bản đã thay đổi, vui lòng thử lại',
            );
          }

          // Chọn version vừa publish làm current.
          const updatedTheme = await tx.theme.update({
            where: {
              id: themeId,
              deletedAt: null,

              status: {
                not: ThemeStatus.ARCHIVED,
              },
            },

            data: {
              currentVersionId: versionId,
            },

            select: themeAdminDetailSelect,
          });

          const publishedVersion = await this.findExistingVersion(
            themeId,
            versionId,
            tx,
          );

          return {
            message: 'Xuất bản phiên bản thành công',

            version: publishedVersion,

            currentVersionId: updatedTheme.currentVersionId,

            isCurrent: true,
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

  // ============================================================
  // ACTIVATE THEME VERSION
  // ============================================================

  /**
   * Chuyển phiên bản hiện tại sang một
   * phiên bản đã xuất bản trước đó.
   */
  async activateVersion(themeId: string, versionId: string) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const theme = await this.findExistingTheme(themeId, tx);

          this.validateNotArchived(theme.status);

          const version = await this.findExistingVersion(
            themeId,
            versionId,
            tx,
          );

          if (!version.isPublished) {
            throw new BadRequestException(
              'Chỉ có thể kích hoạt phiên bản đã xuất bản',
            );
          }

          this.validatePublishableSchema(version.schema);

          if (theme.status === ThemeStatus.PUBLISHED) {
            this.validateActiveCategory(theme.category);
          }

          if (theme.currentVersionId === versionId) {
            return {
              message: 'Phiên bản đang được sử dụng',

              theme: await tx.theme.findUniqueOrThrow({
                where: {
                  id: themeId,
                },

                select: themeAdminDetailSelect,
              }),
            };
          }

          const updatedTheme = await tx.theme.update({
            where: {
              id: themeId,
              deletedAt: null,

              status: {
                not: ThemeStatus.ARCHIVED,
              },
            },

            data: {
              currentVersionId: versionId,
            },

            select: themeAdminDetailSelect,
          });

          return {
            message: 'Chuyển phiên bản thành công',

            theme: updatedTheme,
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

  // ============================================================
  // PUBLISH THEME
  // ============================================================

  /**
   * Đưa theme lên Marketplace.
   */
  async publishTheme(themeId: string) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const theme = await this.findExistingTheme(themeId, tx);

          this.validateNotArchived(theme.status);

          this.validateActiveCategory(theme.category);

          this.validatePricing(theme.price, theme.compareAtPrice);

          const version = theme.currentVersion;

          if (!theme.currentVersionId || !version) {
            throw new BadRequestException('Theme chưa có phiên bản hiện tại');
          }

          if (version.themeId !== themeId) {
            throw new ConflictException('Phiên bản hiện tại không thuộc theme');
          }

          if (!version.isPublished) {
            throw new BadRequestException(
              'Phiên bản hiện tại chưa được xuất bản',
            );
          }

          this.validatePublishableSchema(version.schema);

          if (theme.status === ThemeStatus.PUBLISHED) {
            return {
              message: 'Theme đã được xuất bản',

              theme: await tx.theme.findUniqueOrThrow({
                where: {
                  id: themeId,
                },

                select: themeAdminDetailSelect,
              }),
            };
          }

          const updatedTheme = await tx.theme.update({
            where: {
              id: themeId,
              deletedAt: null,
              status: ThemeStatus.DRAFT,

              currentVersionId: version.id,
            },

            data: {
              status: ThemeStatus.PUBLISHED,
            },

            select: themeAdminDetailSelect,
          });

          return {
            message: 'Xuất bản theme thành công',

            theme: updatedTheme,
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

  // ============================================================
  // UNPUBLISH THEME
  // ============================================================

  /**
   * Tạm thời ẩn theme khỏi Marketplace.
   */
  async unpublishTheme(themeId: string) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const theme = await this.findExistingTheme(themeId, tx);

          this.validateNotArchived(theme.status);

          if (theme.status === ThemeStatus.DRAFT) {
            return {
              message: 'Theme đang ở trạng thái bản nháp',

              theme: await tx.theme.findUniqueOrThrow({
                where: {
                  id: themeId,
                },

                select: themeAdminDetailSelect,
              }),
            };
          }

          const updatedTheme = await tx.theme.update({
            where: {
              id: themeId,
              deletedAt: null,
              status: ThemeStatus.PUBLISHED,
            },

            data: {
              status: ThemeStatus.DRAFT,
            },

            select: themeAdminDetailSelect,
          });

          return {
            message: 'Ngừng xuất bản theme thành công',

            theme: updatedTheme,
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

  // ============================================================
  // ARCHIVE THEME
  // ============================================================

  /**
   * Ngừng kinh doanh theme.
   * Không xóa dữ liệu khách hàng.
   */
  async archiveTheme(themeId: string) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const theme = await this.findExistingTheme(themeId, tx);

          if (theme.status === ThemeStatus.ARCHIVED) {
            return {
              message: 'Theme đã được lưu trữ',

              theme: await tx.theme.findUniqueOrThrow({
                where: {
                  id: themeId,
                },

                select: themeAdminDetailSelect,
              }),
            };
          }

          const updatedTheme = await tx.theme.update({
            where: {
              id: themeId,
              deletedAt: null,

              status: {
                in: [ThemeStatus.DRAFT, ThemeStatus.PUBLISHED],
              },
            },

            data: {
              status: ThemeStatus.ARCHIVED,
            },

            select: themeAdminDetailSelect,
          });

          return {
            message: 'Lưu trữ theme thành công',

            theme: updatedTheme,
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
}
