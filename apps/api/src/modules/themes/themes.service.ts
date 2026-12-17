import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';

import { Prisma, ThemeStatus, CategoryStatus } from '@prisma/client';

import { handlePrismaError } from '../../common/utils/prisma-error.util';
import { PrismaService } from '../../database/prisma.service';
import { generateSlug, isValidSlug } from '../../common/utils/slug.util';

import { CreateThemeDto } from './dto/create-theme.dto';
import { UpdateThemeDto } from './dto/update-theme.dto';
import { QueryAdminThemesDto } from './dto/query-admin-themes.dto';
import { ThemeSortBy } from './dto/query-theme.dto';

import {
  themeListSelect,
  themeAdminDetailSelect,
} from './constants/theme-select.constant';

@Injectable()
export class ThemesService {
  constructor(private readonly prisma: PrismaService) {}

  // ============================================================
  // PRIVATE HELPERS
  // ============================================================

  /**
   * Kiểm tra Category tồn tại và đang hoạt động.
   */
  private async validateCategory(
    categoryId: string,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const category = await db.category.findFirst({
      where: {
        id: categoryId,
        deletedAt: null,
        status: CategoryStatus.ACTIVE,
      },
      select: {
        id: true,
        name: true,
      },
    });

    if (!category) {
      throw new BadRequestException(
        'Danh mục không tồn tại hoặc không hoạt động',
      );
    }

    return category;
  }

  /**
   * Kiểm tra Theme tồn tại và chưa bị xóa.
   */
  private async findExistingTheme(
    id: string,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const theme = await db.theme.findFirst({
      where: {
        id,
        deletedAt: null,
      },
    });

    if (!theme) {
      throw new NotFoundException('Không tìm thấy theme');
    }

    return theme;
  }

  /**
   * Kiểm tra slug không bị trùng lặp.
   * Bao gồm cả các theme đã bị soft delete.
   */
  private async validateUniqueSlug(
    slug: string,
    excludeId?: string,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const existing = await db.theme.findFirst({
      where: {
        slug,
        ...(excludeId && {
          id: {
            not: excludeId,
          },
        }),
      },
      select: {
        id: true,
      },
    });

    if (existing) {
      throw new ConflictException('Slug của theme đã tồn tại');
    }
  }

  /**
   * Chuẩn hóa slug.
   */
  private normalizeSlug(value: string): string {
    const slug = generateSlug(value);

    if (slug.length < 2 || slug.length > 150) {
      throw new BadRequestException('Slug phải có từ 2 đến 150 ký tự');
    }

    return slug;
  }

  /**
   * Kiểm tra giá bán và giá niêm yết.
   */
  private validatePricing(
    price: Prisma.Decimal | number,
    compareAtPrice?: Prisma.Decimal | number | null,
  ) {
    const currentPrice = new Prisma.Decimal(price);

    if (
      !currentPrice.isFinite() ||
      !currentPrice.isInteger() ||
      currentPrice.isNegative() ||
      currentPrice.greaterThan(2147483647)
    ) {
      throw new BadRequestException(
        'Giá bán phải là số nguyên từ 0 đến 2147483647',
      );
    }

    if (compareAtPrice != null) {
      const originalPrice = new Prisma.Decimal(compareAtPrice);

      if (
        !originalPrice.isFinite() ||
        !originalPrice.isInteger() ||
        originalPrice.greaterThan(2147483647) ||
        originalPrice.lessThan(currentPrice)
      ) {
        throw new BadRequestException(
          'Giá niêm yết phải là số nguyên hợp lệ và không nhỏ hơn giá bán',
        );
      }
    }
  }

  /**
   * Xử lý các lỗi Prisma thường gặp.
   */
  private handlePrismaError(error: unknown): never {
    return handlePrismaError(error, {
      duplicate: 'Dữ liệu theme bị trùng lặp',
      notFound: 'Không tìm thấy theme',
      foreignKey: 'Dữ liệu liên kết không hợp lệ',
    });
  }

  /**
   * Xác định thứ tự sắp xếp danh sách theme.
   */
  private getOrderBy(
    sortBy?: ThemeSortBy,
  ): Prisma.ThemeOrderByWithRelationInput[] {
    switch (sortBy) {
      case ThemeSortBy.PRICE_ASC:
        return [{ price: 'asc' }, { id: 'asc' }];

      case ThemeSortBy.PRICE_DESC:
        return [{ price: 'desc' }, { id: 'asc' }];

      case ThemeSortBy.NAME_ASC:
        return [{ name: 'asc' }, { id: 'asc' }];

      case ThemeSortBy.NEWEST:
      default:
        return [{ createdAt: 'desc' }, { id: 'desc' }];
    }
  }

  // ============================================================
  // ADMIN THEME CRUD
  // ============================================================

  /**
   * Tạo theme mới.
   * POST /themes
   */
  async create(dto: CreateThemeDto) {
    const name = dto.name.trim();

    const slug = this.resolveThemeSlug(dto.name, dto.slug);

    this.validatePricing(dto.price, dto.compareAtPrice);

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await this.validateCategory(dto.categoryId, tx);

          await this.validateUniqueSlug(slug, undefined, tx);

          return tx.theme.create({
            data: {
              categoryId: dto.categoryId,

              name,
              slug,

              description: dto.description ?? null,
              thumbnail: dto.thumbnail ?? null,
              previewUrl: dto.previewUrl ?? null,

              price: new Prisma.Decimal(dto.price),

              compareAtPrice:
                dto.compareAtPrice != null
                  ? new Prisma.Decimal(dto.compareAtPrice)
                  : null,

              status: ThemeStatus.DRAFT,
              currentVersionId: null,
            },

            select: themeAdminDetailSelect,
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

  /**
   * Lấy danh sách theme dành cho Admin.
   * GET /themes/admin
   */
  async findAllAdmin(query: QueryAdminThemesDto) {
    const {
      page = 1,
      limit = 12,
      search,
      categoryId,
      categorySlug,
      status,
      minPrice,
      maxPrice,
      sortBy,
    } = query;

    if (
      minPrice !== undefined &&
      maxPrice !== undefined &&
      minPrice > maxPrice
    ) {
      throw new BadRequestException(
        'Giá tối thiểu không được lớn hơn giá tối đa',
      );
    }

    const keyword = search?.trim();

    const where: Prisma.ThemeWhereInput = {
      deletedAt: null,

      ...(status && {
        status,
      }),

      ...(categoryId && {
        categoryId,
      }),

      ...(categorySlug && {
        category: {
          slug: categorySlug,
        },
      }),

      ...(keyword && {
        OR: [
          {
            name: {
              contains: keyword,
              mode: 'insensitive',
            },
          },
          {
            slug: {
              contains: keyword,
              mode: 'insensitive',
            },
          },
          {
            description: {
              contains: keyword,
              mode: 'insensitive',
            },
          },
        ],
      }),

      ...(minPrice !== undefined || maxPrice !== undefined
        ? {
            price: {
              ...(minPrice !== undefined && {
                gte: minPrice,
              }),

              ...(maxPrice !== undefined && {
                lte: maxPrice,
              }),
            },
          }
        : {}),
    };

    const skip = (page - 1) * limit;

    const [items, total] = await this.prisma.$transaction(
      [
        this.prisma.theme.findMany({
          where,
          skip,
          take: limit,

          orderBy: this.getOrderBy(sortBy),

          select: {
            ...themeListSelect,

            _count: {
              select: {
                versions: true,
                projects: true,
              },
            },
          },
        }),

        this.prisma.theme.count({
          where,
        }),
      ],
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );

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

  /**
   * Lấy chi tiết theme dành cho Admin.
   * GET /themes/admin/:id
   */
  async findOneAdmin(id: string) {
    const theme = await this.prisma.theme.findFirst({
      where: {
        id,
        deletedAt: null,
      },

      select: themeAdminDetailSelect,
    });

    if (!theme) {
      throw new NotFoundException('Không tìm thấy theme');
    }

    return theme;
  }

  /**
   * Cập nhật thông tin theme.
   * PATCH /themes/:id
   */
  async update(id: string, dto: UpdateThemeDto) {
    if (Object.values(dto).every((value) => value === undefined)) {
      throw new BadRequestException('Không có dữ liệu cần cập nhật');
    }

    if (
      dto.name === null ||
      dto.slug === null ||
      dto.categoryId === null ||
      dto.price === null
    ) {
      throw new BadRequestException('Dữ liệu cập nhật không hợp lệ');
    }
    if (dto.slug !== undefined && !isValidSlug(dto.slug)) {
      throw new BadRequestException(
        'Slug không hợp lệ hoặc thuộc danh sách dành riêng',
      );
    }

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const existing = await this.findExistingTheme(id, tx);

          if (existing.status === ThemeStatus.ARCHIVED) {
            throw new ConflictException('Không thể cập nhật theme đã lưu trữ');
          }

          const data: Prisma.ThemeUpdateInput = {};

          // 1. Cập nhật tên
          if (dto.name !== undefined) {
            data.name = dto.name.trim();
          }

          // 2. Cập nhật slug
          if (dto.slug !== undefined) {
            const slug = this.normalizeSlug(dto.slug);

            if (slug !== existing.slug) {
              const publishedVersions = await tx.themeVersion.count({
                where: {
                  themeId: id,
                  isPublished: true,
                },
              });

              if (
                existing.status === ThemeStatus.PUBLISHED ||
                publishedVersions > 0
              ) {
                throw new ConflictException(
                  'Không thể thay đổi slug của theme đã xuất bản phiên bản',
                );
              }

              await this.validateUniqueSlug(slug, id, tx);

              data.slug = slug;
            }
          }

          // 3. Cập nhật Category
          if (
            dto.categoryId !== undefined &&
            dto.categoryId !== existing.categoryId
          ) {
            await this.validateCategory(dto.categoryId, tx);

            data.category = {
              connect: {
                id: dto.categoryId,
              },
            };
          }

          // 4. Cập nhật metadata
          if (dto.description !== undefined) {
            data.description = dto.description;
          }

          if (dto.thumbnail !== undefined) {
            data.thumbnail = dto.thumbnail;
          }

          if (dto.previewUrl !== undefined) {
            data.previewUrl = dto.previewUrl;
          }

          // 5. Xác định giá sau khi cập nhật
          const nextPrice =
            dto.price !== undefined
              ? new Prisma.Decimal(dto.price)
              : existing.price;

          const nextCompareAtPrice =
            dto.compareAtPrice === undefined
              ? existing.compareAtPrice
              : dto.compareAtPrice === null
                ? null
                : new Prisma.Decimal(dto.compareAtPrice);

          this.validatePricing(nextPrice, nextCompareAtPrice);

          if (dto.price !== undefined) {
            data.price = nextPrice;
          }

          if (dto.compareAtPrice !== undefined) {
            data.compareAtPrice = nextCompareAtPrice;
          }

          // 6. Lưu thay đổi
          return tx.theme.update({
            where: {
              id,
              deletedAt: null,
              status: { not: ThemeStatus.ARCHIVED },
            },

            data,

            select: themeAdminDetailSelect,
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

  /**
   * Xóa mềm theme.
   * DELETE /themes/:id
   */
  async remove(id: string) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const theme = await this.findExistingTheme(id, tx);

          if (theme.status === ThemeStatus.PUBLISHED) {
            throw new ConflictException(
              'Vui lòng ngừng xuất bản theme trước khi xóa',
            );
          }

          const result = await tx.theme.updateMany({
            where: {
              id,
              deletedAt: null,

              status: {
                not: ThemeStatus.PUBLISHED,
              },
            },

            data: {
              status: ThemeStatus.ARCHIVED,
              deletedAt: new Date(),
            },
          });

          if (result.count !== 1) {
            throw new ConflictException('Theme đã thay đổi, vui lòng thử lại');
          }

          return {
            message: 'Xóa theme thành công',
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
  private resolveThemeSlug(name: string, inputSlug?: string): string {
    const slug = inputSlug === undefined ? generateSlug(name) : inputSlug;

    if (!isValidSlug(slug)) {
      throw new BadRequestException(
        'Slug không hợp lệ hoặc thuộc danh sách dành riêng',
      );
    }

    return slug;
  }
  // ============================================================
  // THEME VERSION MANAGEMENT
  // Milestone 3.7.3
  // ============================================================

  // ============================================================
  // PUBLISH / UNPUBLISH / ARCHIVE
  // Milestone 3.7.4
  // ============================================================

  // ============================================================
  // PUBLIC THEME MARKETPLACE
  // Milestone 3.7.5
  // ============================================================
}
