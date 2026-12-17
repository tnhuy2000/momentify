import {
  ConflictException,
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, CategoryStatus } from '@prisma/client';
import { handlePrismaError } from '../../common/utils/prisma-error.util';
import { PrismaService } from '../../database/prisma.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { QueryCategoriesDto } from './dto/query-categories.dto';

const publicCategorySelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  thumbnail: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CategorySelect;

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async findPublic(query: QueryCategoriesDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.CategoryWhereInput = {
      status: CategoryStatus.ACTIVE,
      deletedAt: null,
    };

    const [items, total] = await this.prisma.$transaction(
      [
        this.prisma.category.findMany({
          where,
          select: publicCategorySelect,
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
          skip,
          take: limit,
        }),
        this.prisma.category.count({ where }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    return {
      items,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findPublicBySlug(slug: string) {
    const category = await this.prisma.category.findFirst({
      where: {
        slug,
        status: CategoryStatus.ACTIVE,
        deletedAt: null,
      },
      select: publicCategorySelect,
    });

    if (!category) {
      throw new NotFoundException('Category not found.');
    }

    return category;
  }

  async findAllAdmin(query: QueryCategoriesDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.CategoryWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              {
                name: {
                  contains: query.search,
                  mode: 'insensitive',
                },
              },
              {
                slug: {
                  contains: query.search,
                  mode: 'insensitive',
                },
              },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction(
      [
        this.prisma.category.findMany({
          where,
          select: {
            ...publicCategorySelect,
            status: true,
          },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }],
          skip,
          take: limit,
        }),
        this.prisma.category.count({ where }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    return {
      items,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findOneAdmin(id: string) {
    const category = await this.prisma.category.findFirst({
      where: {
        id,
        deletedAt: null,
      },
      select: {
        ...publicCategorySelect,
        status: true,
      },
    });

    if (!category) {
      throw new NotFoundException('Category not found.');
    }

    return category;
  }

  private handlePrismaError(error: unknown): never {
    return handlePrismaError(error, {
      duplicate: 'Category slug already exists.',
      notFound: 'Category not found.',
    });
  }

  async create(dto: CreateCategoryDto) {
    const slug = dto.slug.trim().toLowerCase();
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const existing = await tx.category.findUnique({ where: { slug } });
          if (existing) {
            throw new ConflictException('Category slug already exists.');
          }
          return tx.category.create({
            data: {
              name: dto.name.trim(),
              slug,
              description: dto.description?.trim(),
              thumbnail: dto.thumbnail?.trim(),
              sortOrder: dto.sortOrder ?? 0,
            },
            select: { ...publicCategorySelect, status: true },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async update(id: string, dto: UpdateCategoryDto) {
    const data: Prisma.CategoryUpdateInput = {};
    if (dto.name === null || dto.slug === null || dto.sortOrder === null) {
      throw new BadRequestException('Invalid category data.');
    }
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.slug !== undefined) data.slug = dto.slug.trim().toLowerCase();
    if (dto.description !== undefined)
      data.description = dto.description?.trim() ?? null;
    if (dto.thumbnail !== undefined)
      data.thumbnail = dto.thumbnail?.trim() ?? null;
    if (dto.sortOrder !== undefined) data.sortOrder = dto.sortOrder;
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('No category data to update.');
    }
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          return tx.category.update({
            where: { id, deletedAt: null },
            data,
            select: { ...publicCategorySelect, status: true },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async updateStatus(id: string, status: CategoryStatus) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          return tx.category.update({
            where: { id, deletedAt: null },
            data: { status },
            select: { ...publicCategorySelect, status: true },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async remove(id: string) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          return tx.category.update({
            where: { id, deletedAt: null },
            data: { deletedAt: new Date(), status: CategoryStatus.INACTIVE },
            select: { id: true, name: true, slug: true, deletedAt: true },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      this.handlePrismaError(error);
    }
  }
}
