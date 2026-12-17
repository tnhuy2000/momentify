import { CategoryStatus, Prisma, ThemeStatus } from '@prisma/client';
import type { PrismaService } from '../../src/database/prisma.service';

export const THEME_ID = 'theme-1';
export const VERSION_ID = 'version-1';
export const CATEGORY_ID = 'category-1';

export function validSchema() {
  return {
    schemaVersion: 1,
    sections: [
      { id: 'hero', type: 'wedding-hero' },
      { id: 'event', type: 'event-info' },
    ],
    defaultData: { groomName: 'Minh', brideName: 'Linh' },
  };
}

export function makeVersion() {
  return {
    id: VERSION_ID,
    themeId: THEME_ID,
    version: 1,
    name: 'Version 1',
    description: null,
    thumbnail: null,
    schema: validSchema(),
    styles: null,
    isPublished: false,
    _count: { projects: 0, currentFor: 0 },
  };
}

export function makeTheme() {
  return {
    id: THEME_ID,
    categoryId: CATEGORY_ID,
    name: 'Thiệp cưới',
    slug: 'thiep-cuoi',
    description: null,
    thumbnail: null,
    previewUrl: null,
    price: new Prisma.Decimal(29000),
    compareAtPrice: new Prisma.Decimal(49000),
    status: ThemeStatus.DRAFT as ThemeStatus,
    deletedAt: null,
    currentVersionId: null as string | null,
    currentVersion: null as ReturnType<typeof makeVersion> | null,
    category: {
      id: CATEGORY_ID,
      name: 'Đám cưới',
      slug: 'dam-cuoi',
      status: CategoryStatus.ACTIVE as CategoryStatus,
      deletedAt: null as Date | null,
    },
  };
}

export function knownPrismaError(code: string) {
  return new Prisma.PrismaClientKnownRequestError('Unit test', {
    code,
    clientVersion: '6.19.3',
  });
}

/**
 * Không tạo PrismaClient thật. Callback transaction chạy trên mock tx;
 * array transaction trả về Promise.all để test kết quả phân trang.
 * Không mô phỏng commit, rollback hoặc isolation của PostgreSQL.
 */
export function createPrismaMock() {
  const tx = {
    category: { findFirst: jest.fn() },
    theme: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    themeVersion: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    $queryRaw: jest.fn(),
  };

  const mock = {
    ...tx,
    $transaction: jest.fn(
      async (operation: ((client: typeof tx) => unknown) | unknown[]) =>
        typeof operation === 'function'
          ? operation(tx)
          : Promise.all(operation),
    ),
  };

  return { mock, tx, prisma: mock as unknown as PrismaService };
}
