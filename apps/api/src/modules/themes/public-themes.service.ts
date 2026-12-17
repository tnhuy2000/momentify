import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';

import { Prisma, ThemeStatus, CategoryStatus } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';

import { QueryThemesDto, ThemeSortBy } from './dto/query-theme.dto';

import {
  publicThemeListSelect,
  publicThemeDetailSelect,
  publicThemePreviewSelect,
} from './constants/public-theme-select.constant';

@Injectable()
export class PublicThemesService {
  constructor(private readonly prisma: PrismaService) {}

  // ============================================================
  // PRIVATE HELPERS
  // ============================================================

  /**
   * Điều kiện cơ bản để Theme xuất hiện công khai.
   */
  private getPublicThemeWhere(): Prisma.ThemeWhereInput {
    return {
      status: ThemeStatus.PUBLISHED,

      deletedAt: null,

      currentVersionId: {
        not: null,
      },

      category: {
        is: {
          status: CategoryStatus.ACTIVE,
          deletedAt: null,
        },
      },

      currentVersion: {
        is: {
          isPublished: true,
        },
      },
    };
  }

  /**
   * Lấy ID của các theme có currentVersion
   * thực sự thuộc chính theme đó.
   *
   * Prisma Schema hiện tại chưa có composite
   * foreign key bảo đảm điều kiện này.
   */
  private async getValidThemeIds(
    db: Prisma.TransactionClient,
  ): Promise<string[]> {
    const rows = await db.$queryRaw<Array<{ id: string }>>`
      SELECT t."id"
      FROM "themes" AS t
      INNER JOIN "theme_versions" AS v
        ON v."id" = t."currentVersionId"
        AND v."themeId" = t."id"
      INNER JOIN "categories" AS c
        ON c."id" = t."categoryId"
      WHERE t."status" = 'PUBLISHED'
        AND t."deletedAt" IS NULL
        AND v."isPublished" = true
        AND c."status" = 'ACTIVE'
        AND c."deletedAt" IS NULL
    `;

    return rows.map((row) => row.id);
  }

  /**
   * Xây dựng điều kiện tìm kiếm và lọc.
   */
  private buildFilterWhere(query: QueryThemesDto): Prisma.ThemeWhereInput {
    const { search, categoryId, categorySlug, minPrice, maxPrice } = query;

    if (
      minPrice !== undefined &&
      maxPrice !== undefined &&
      minPrice > maxPrice
    ) {
      throw new BadRequestException(
        'Giá tối thiểu không được lớn hơn giá tối đa',
      );
    }

    const conditions: Prisma.ThemeWhereInput[] = [];

    // 1. Search
    const keyword = search?.trim();

    if (keyword) {
      conditions.push({
        OR: [
          {
            name: {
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
          {
            slug: {
              contains: keyword,
              mode: 'insensitive',
            },
          },
        ],
      });
    }

    // 2. Category ID
    if (categoryId) {
      conditions.push({
        categoryId,
      });
    }

    // 3. Category Slug
    if (categorySlug) {
      conditions.push({
        category: {
          is: {
            slug: categorySlug,
          },
        },
      });
    }

    // 4. Price
    if (minPrice !== undefined || maxPrice !== undefined) {
      const priceFilter: Prisma.DecimalFilter = {};

      if (minPrice !== undefined) {
        priceFilter.gte = minPrice;
      }

      if (maxPrice !== undefined) {
        priceFilter.lte = maxPrice;
      }

      conditions.push({
        price: priceFilter,
      });
    }

    return {
      AND: conditions,
    };
  }

  /**
   * Sắp xếp theme.
   *
   * Sử dụng id làm tie-breaker để kết quả
   * phân trang có thứ tự ổn định.
   */
  private getOrderBy(
    sortBy: ThemeSortBy,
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

  /**
   * Chuẩn hóa Prisma Decimal thành number.
   *
   * Momentify sử dụng giá VND nguyên.
   */
  private serializeThemePrice<
    T extends {
      price: Prisma.Decimal;
      compareAtPrice?: Prisma.Decimal | null;
    },
  >(theme: T) {
    const { price, compareAtPrice, ...rest } = theme;

    return {
      ...rest,

      price: price.toNumber(),

      ...(compareAtPrice !== undefined
        ? {
            compareAtPrice: compareAtPrice?.toNumber() ?? null,
          }
        : {}),

      currency: 'VND',

      isFree: price.isZero(),
    };
  }

  /**
   * Tính thông tin phân trang.
   */
  private buildPaginationMeta(page: number, limit: number, total: number) {
    const totalPages = Math.ceil(total / limit);

    return {
      page,
      limit,
      total,
      totalPages,

      hasNextPage: page < totalPages,

      hasPreviousPage: page > 1 && totalPages > 0,
    };
  }

  // ============================================================
  // GET PUBLIC THEMES
  // ============================================================

  /**
   * GET /themes
   */
  async findAll(query: QueryThemesDto) {
    const { page = 1, limit = 12, sortBy = ThemeSortBy.NEWEST } = query;

    const skip = (page - 1) * limit;

    const filterWhere = this.buildFilterWhere(query);

    return this.prisma.$transaction(
      async (tx) => {
        const validThemeIds = await this.getValidThemeIds(tx);

        const where: Prisma.ThemeWhereInput = {
          AND: [
            this.getPublicThemeWhere(),

            filterWhere,

            {
              id: {
                in: validThemeIds,
              },
            },
          ],
        };

        const [items, total] = await Promise.all([
          tx.theme.findMany({
            where,

            skip,
            take: limit,

            orderBy: this.getOrderBy(sortBy),

            select: publicThemeListSelect,
          }),

          tx.theme.count({
            where,
          }),
        ]);

        return {
          items: items.map((theme) => this.serializeThemePrice(theme)),

          meta: this.buildPaginationMeta(page, limit, total),
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );
  }

  // ============================================================
  // GET PUBLIC THEME DETAIL
  // ============================================================

  /**
   * GET /themes/:slug
   */
  async findOneBySlug(slug: string) {
    const theme = await this.prisma.theme.findFirst({
      where: {
        AND: [this.getPublicThemeWhere(), { slug }],
      },

      select: {
        ...publicThemeDetailSelect,

        currentVersion: {
          select: {
            ...publicThemeDetailSelect.currentVersion.select,

            themeId: true,
          },
        },
      },
    });

    if (
      !theme ||
      !theme.currentVersion ||
      theme.currentVersion.themeId !== theme.id
    ) {
      throw new NotFoundException('Không tìm thấy mẫu thiệp');
    }

    // Không trả về themeId nội bộ của version.
    const { themeId: versionThemeId, ...currentVersion } = theme.currentVersion;

    return this.serializeThemePrice({
      ...theme,
      currentVersion,
    });
  }

  // ============================================================
  // GET PUBLIC THEME PREVIEW
  // ============================================================

  /**
   * GET /themes/:slug/preview
   */
  async getPreviewBySlug(slug: string) {
    const theme = await this.prisma.theme.findFirst({
      where: {
        AND: [this.getPublicThemeWhere(), { slug }],
      },

      select: {
        ...publicThemePreviewSelect,

        currentVersion: {
          select: {
            ...publicThemePreviewSelect.currentVersion.select,

            themeId: true,
          },
        },
      },
    });

    if (
      !theme ||
      !theme.currentVersion ||
      theme.currentVersion.themeId !== theme.id
    ) {
      throw new NotFoundException('Không tìm thấy mẫu thiệp');
    }

    const version = theme.currentVersion;

    const schema = version.schema;

    // Kiểm tra cấu trúc cơ bản để tránh
    // trả về preview không thể render.
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
      throw new NotFoundException('Mẫu thiệp chưa khả dụng');
    }

    const schemaVersion = schema.schemaVersion;

    const sections = schema.sections;

    const defaultData = schema.defaultData;

    if (
      typeof schemaVersion !== 'number' ||
      !Number.isInteger(schemaVersion) ||
      schemaVersion < 1 ||
      !Array.isArray(sections) ||
      sections.length === 0 ||
      !defaultData ||
      typeof defaultData !== 'object' ||
      Array.isArray(defaultData)
    ) {
      throw new NotFoundException('Mẫu thiệp chưa khả dụng');
    }

    return {
      theme: this.serializeThemePrice({
        id: theme.id,
        name: theme.name,
        slug: theme.slug,
        thumbnail: theme.thumbnail,
        price: theme.price,
      }),

      version: {
        id: version.id,
        version: version.version,
      },

      schema: {
        schemaVersion,
        sections,
      },

      styles: version.styles ?? {},

      data: defaultData,
    };
  }
}
