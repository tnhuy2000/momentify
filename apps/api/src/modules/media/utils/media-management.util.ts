import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { MediaStatus } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import {
  MEDIA_LIST_MAX_LIMIT,
  MEDIA_LIST_MAX_PAGE,
  MEDIA_LIST_PAGE_SIZE,
} from '../constants/media-management.constants';
import { MediaLibraryState } from '../dto/query-media.dto';
import type { QueryAdminMediaDto, QueryMediaDto } from '../dto/query-media.dto';

export function assertActorId(id: unknown): asserts id is string {
  if (
    typeof id !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
    /[^a-zA-Z0-9_-]/.test(id)
  ) {
    throw new UnauthorizedException();
  }
}

export function assertMediaId(id: unknown): asserts id is string {
  if (
    typeof id !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
    /[^a-zA-Z0-9_-]/.test(id)
  ) {
    throw new BadRequestException('ID không hợp lệ');
  }
}

export function assertOptimizedKey(row: {
  userId: string;
  fileName: string;
  storageKey: string;
}): void {
  // Object key MUST match the stored owner and generated WebP filename.
  if (
    !/^[a-zA-Z0-9_-]{1,128}$/.test(row.userId) ||
    /[^a-zA-Z0-9_-]/.test(row.userId) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/.test(
      row.fileName,
    ) ||
    row.fileName.length !== 41 ||
    row.storageKey !== `users/${row.userId}/images/${row.fileName}`
  ) {
    throw new ConflictException('Dữ liệu lưu trữ ảnh không nhất quán');
  }
}

export function parseMediaQuery(
  query: QueryMediaDto | QueryAdminMediaDto,
  admin = false,
) {
  if (!query || typeof query !== 'object' || Array.isArray(query))
    throw new BadRequestException('Query không hợp lệ');
  const allowed = admin
    ? ['page', 'limit', 'search', 'library', 'userId', 'status']
    : ['page', 'limit', 'search', 'library'];
  if (Object.keys(query).some((key) => !allowed.includes(key)))
    throw new BadRequestException('Query chứa trường không được phép');
  const {
    page = 1,
    limit = MEDIA_LIST_PAGE_SIZE,
    search,
    library = admin ? MediaLibraryState.ALL : MediaLibraryState.ACTIVE,
  } = query;
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > MEDIA_LIST_MAX_PAGE ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > MEDIA_LIST_MAX_LIMIT ||
    !Object.values(MediaLibraryState).includes(library)
  ) {
    throw new BadRequestException(
      'Thông số phân trang hoặc trạng thái thư viện không hợp lệ',
    );
  }
  if (
    search !== undefined &&
    (typeof search !== 'string' ||
      search.length > 120 ||
      /[\u0000\p{Surrogate}]/u.test(search))
  ) {
    throw new BadRequestException('Từ khóa không hợp lệ');
  }
  // Prisma contains maps to SQL LIKE/ILIKE. Treat wildcard characters literally.
  const keyword = search?.trim().replace(/[\\%_]/g, '\\$&');
  const where: Prisma.MediaAssetWhereInput = {
    ...(library === MediaLibraryState.ACTIVE && { archivedAt: null }),
    ...(library === MediaLibraryState.ARCHIVED && {
      archivedAt: { not: null },
    }),
    ...(keyword && {
      OR: [
        { originalName: { contains: keyword, mode: 'insensitive' } },
        { fileName: { contains: keyword, mode: 'insensitive' } },
      ],
    }),
  };
  if (admin) {
    const { userId, status } = query as QueryAdminMediaDto;
    if (userId !== undefined) {
      assertMediaId(userId);
      where.userId = userId;
    }
    if (status !== undefined) {
      if (!Object.values(MediaStatus).includes(status))
        throw new BadRequestException('Trạng thái không hợp lệ');
      where.status = status;
    }
  }
  return { page, limit, where };
}

export function serializeMedia<
  T extends { sizeBytes: bigint; originalSizeBytes: bigint | null },
>(row: T) {
  return {
    ...row,
    sizeBytes: row.sizeBytes.toString(),
    originalSizeBytes: row.originalSizeBytes?.toString() ?? null,
  };
}

export function pageMeta(page: number, limit: number, total: number) {
  return {
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
    hasNextPage: page * limit < total,
    hasPreviousPage: page > 1,
  };
}
