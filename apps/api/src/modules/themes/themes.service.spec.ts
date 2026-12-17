import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { CategoryStatus, Prisma, ThemeStatus } from '@prisma/client';
import { ThemesService } from './themes.service';
import { ThemeSortBy } from './dto/query-theme.dto';
import {
  CATEGORY_ID,
  THEME_ID,
  createPrismaMock,
  knownPrismaError,
  makeTheme,
} from '../../../test/helpers/theme-test.factory';

describe('ThemesService', () => {
  let service: ThemesService;
  let mock: ReturnType<typeof createPrismaMock>['mock'];

  const dto = { name: '  Thiệp cưới  ', categoryId: CATEGORY_ID, price: 29000 };

  beforeEach(() => {
    const fixture = createPrismaMock();
    mock = fixture.mock;
    service = new ThemesService(fixture.prisma);
    mock.category.findFirst.mockResolvedValue(makeTheme().category);
    mock.theme.findFirst.mockResolvedValue(makeTheme());
    mock.themeVersion.count.mockResolvedValue(0);
    mock.theme.update.mockResolvedValue(makeTheme());
    mock.theme.updateMany.mockResolvedValue({ count: 1 });
  });

  describe('create', () => {
    beforeEach(() => {
      mock.theme.findFirst.mockResolvedValue(null);
      mock.theme.create.mockResolvedValue(makeTheme());
    });

    it('creates a DRAFT with normalized slug and no current version', async () => {
      await expect(service.create(dto)).resolves.toEqual(makeTheme());
      expect(mock.category.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: CATEGORY_ID, status: CategoryStatus.ACTIVE, deletedAt: null },
        }),
      );
      expect(mock.theme.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { slug: 'thiep-cuoi' } }),
      );
      expect(mock.theme.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            name: 'Thiệp cưới',
            slug: 'thiep-cuoi',
            price: new Prisma.Decimal(29000),
            status: ThemeStatus.DRAFT,
            currentVersionId: null,
          }),
        }),
      );
      expect(mock.$transaction).toHaveBeenCalledWith(
        expect.any(Function),
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    });

    it('accepts a free theme', async () => {
      await service.create({ ...dto, price: 0 });
      expect(mock.theme.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ price: new Prisma.Decimal(0) }) }),
      );
    });

    it.each(['admin', 'api', 'invalid slug'])('rejects invalid/reserved slug %s', async (slug) => {
      await expect(service.create({ ...dto, slug })).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.theme.create).not.toHaveBeenCalled();
    });

    it.each([-1, 12.5, 2147483648])('rejects invalid price %s', async (price) => {
      await expect(service.create({ ...dto, price })).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.$transaction).not.toHaveBeenCalled();
    });

    it('rejects compareAtPrice below price', async () => {
      await expect(service.create({ ...dto, compareAtPrice: 1000 })).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.theme.create).not.toHaveBeenCalled();
    });

    it('rejects a missing or inactive category', async () => {
      mock.category.findFirst.mockResolvedValue(null);
      await expect(service.create(dto)).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.theme.create).not.toHaveBeenCalled();
    });

    it('rejects duplicate slug, including soft-deleted records', async () => {
      mock.theme.findFirst.mockResolvedValue({ id: 'existing-theme' });
      await expect(service.create(dto)).rejects.toBeInstanceOf(ConflictException);
      expect(mock.theme.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { slug: 'thiep-cuoi' } }),
      );
      expect(mock.theme.create).not.toHaveBeenCalled();
    });

    it.each(['P2002', 'P2034'])('maps Prisma %s to 409', async (code) => {
      mock.theme.create.mockRejectedValue(knownPrismaError(code));
      await expect(service.create(dto)).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('findAllAdmin', () => {
    it('filters soft-deleted rows, sorts and paginates', async () => {
      mock.theme.findMany.mockResolvedValue([makeTheme()]);
      mock.theme.count.mockResolvedValue(25);
      const result = await service.findAllAdmin({
        page: 2,
        limit: 10,
        status: ThemeStatus.DRAFT,
        categoryId: CATEGORY_ID,
        sortBy: ThemeSortBy.PRICE_ASC,
      });
      expect(result.meta).toEqual({
        page: 2, limit: 10, total: 25, totalPages: 3,
        hasNextPage: true, hasPreviousPage: true,
      });
      expect(mock.theme.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { deletedAt: null, status: ThemeStatus.DRAFT, categoryId: CATEGORY_ID },
          skip: 10, take: 10,
          orderBy: [{ price: 'asc' }, { id: 'asc' }],
        }),
      );
      expect(mock.theme.count).toHaveBeenCalledWith({
        where: { deletedAt: null, status: ThemeStatus.DRAFT, categoryId: CATEGORY_ID },
      });
      expect(mock.$transaction).toHaveBeenCalledWith(
        expect.any(Array),
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    });

    it('rejects reversed price range', async () => {
      await expect(service.findAllAdmin({ page: 1, limit: 12, sortBy: ThemeSortBy.NEWEST, minPrice: 50000, maxPrice: 10000 })).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.theme.findMany).not.toHaveBeenCalled();
    });
  });

  describe('findOneAdmin', () => {
    it('looks up only a non-deleted theme', async () => {
      await expect(service.findOneAdmin(THEME_ID)).resolves.toEqual(makeTheme());
      expect(mock.theme.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: THEME_ID, deletedAt: null } }));
    });
    it('throws 404 for an unavailable theme', async () => {
      mock.theme.findFirst.mockResolvedValue(null);
      await expect(service.findOneAdmin(THEME_ID)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('update', () => {
    it('updates metadata with an archive guard', async () => {
      await service.update(THEME_ID, { name: '  Mẫu mới  ' });
      expect(mock.theme.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: THEME_ID, deletedAt: null, status: { not: ThemeStatus.ARCHIVED } },
          data: { name: 'Mẫu mới' },
        }),
      );
    });
    it('rejects empty updates', async () => {
      await expect(service.update(THEME_ID, {})).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.$transaction).not.toHaveBeenCalled();
    });
    it('rejects archived theme updates', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...makeTheme(), status: ThemeStatus.ARCHIVED });
      await expect(service.update(THEME_ID, { name: 'New' })).rejects.toBeInstanceOf(ConflictException);
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('rejects slug changes after a version was published', async () => {
      mock.themeVersion.count.mockResolvedValue(1);
      await expect(service.update(THEME_ID, { slug: 'new-slug' })).rejects.toBeInstanceOf(ConflictException);
      expect(mock.themeVersion.count).toHaveBeenCalledWith({ where: { themeId: THEME_ID, isPublished: true } });
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('validates new price against existing compareAtPrice', async () => {
      await expect(service.update(THEME_ID, { price: 50000 })).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('maps a concurrent missing record to 404', async () => {
      mock.theme.update.mockRejectedValue(knownPrismaError('P2025'));
      await expect(service.update(THEME_ID, { name: 'New' })).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('remove', () => {
    it('soft-deletes a draft instead of deleting customer data', async () => {
      await expect(service.remove(THEME_ID)).resolves.toEqual({ message: 'Xóa theme thành công' });
      expect(mock.theme.updateMany).toHaveBeenCalledWith({
        where: { id: THEME_ID, deletedAt: null, status: { not: ThemeStatus.PUBLISHED } },
        data: { status: ThemeStatus.ARCHIVED, deletedAt: expect.any(Date) },
      });
    });
    it('rejects removing a published theme', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...makeTheme(), status: ThemeStatus.PUBLISHED });
      await expect(service.remove(THEME_ID)).rejects.toBeInstanceOf(ConflictException);
      expect(mock.theme.updateMany).not.toHaveBeenCalled();
    });
    it('returns 409 if the guarded write affects zero rows', async () => {
      mock.theme.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.remove(THEME_ID)).rejects.toBeInstanceOf(ConflictException);
    });
  });
});
