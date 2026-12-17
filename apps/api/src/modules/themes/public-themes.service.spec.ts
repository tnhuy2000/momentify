import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma, ThemeStatus } from '@prisma/client';
import { PublicThemesService } from './public-themes.service';
import { ThemeSortBy } from './dto/query-theme.dto';
import {
  THEME_ID, VERSION_ID, createPrismaMock, makeTheme, makeVersion, validSchema,
} from '../../../test/helpers/theme-test.factory';

describe('PublicThemesService', () => {
  let service: PublicThemesService;
  let mock: ReturnType<typeof createPrismaMock>['mock'];

  const publicTheme = () => ({
    ...makeTheme(),
    status: ThemeStatus.PUBLISHED,
    price: new Prisma.Decimal(49000),
    compareAtPrice: new Prisma.Decimal(79000),
    currentVersionId: VERSION_ID,
    currentVersion: { ...makeVersion(), isPublished: true },
  });

  const query = { page: 1, limit: 12, sortBy: ThemeSortBy.NEWEST };

  beforeEach(() => {
    const fixture = createPrismaMock();
    mock = fixture.mock;
    service = new PublicThemesService(fixture.prisma);
    mock.theme.findFirst.mockResolvedValue(publicTheme());
    mock.$queryRaw.mockResolvedValue([]);
    mock.theme.findMany.mockResolvedValue([]);
    mock.theme.count.mockResolvedValue(0);
  });

  it('rejects reversed price range', async () => {
    await expect(service.findAll({ ...query, minPrice: 50000, maxPrice: 10000 })).rejects.toBeInstanceOf(BadRequestException);
    expect(mock.$transaction).not.toHaveBeenCalled();
  });

  it('returns an empty marketplace when no eligible themes exist', async () => {
    await expect(service.findAll(query)).resolves.toMatchObject({
      items: [],
      meta: { total: 0 },
    });
  });

  it('returns public detail with numeric prices and hides currentVersion.themeId', async () => {
    const detail = await service.findOneBySlug('thiep-cuoi');
    expect(detail).toMatchObject({
      id: THEME_ID,
      price: 49000,
      compareAtPrice: 79000,
      currency: 'VND',
      isFree: false,
      currentVersion: { id: VERSION_ID, version: 1 },
    });
    expect(detail.currentVersion).not.toHaveProperty('themeId');
    expect(mock.theme.findFirst).toHaveBeenCalledWith(
  expect.objectContaining({
    where: expect.objectContaining({
      AND: expect.arrayContaining([
        expect.objectContaining({
          status: ThemeStatus.PUBLISHED,
          deletedAt: null,

          category: {
            is: {
              status: 'ACTIVE',
              deletedAt: null,
            },
          },

          currentVersionId: {
            not: null,
          },

          currentVersion: {
            is: {
              isPublished: true,
            },
          },
        }),

        expect.objectContaining({
          slug: 'thiep-cuoi',
        }),
      ]),
    }),
  }),
);
  });

  it('returns 404 for a theme outside the public marketplace', async () => {
    mock.theme.findFirst.mockResolvedValue(null);
    await expect(service.findOneBySlug('missing')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.getPreviewBySlug('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns 404 when current version belongs to another theme', async () => {
    mock.theme.findFirst.mockResolvedValue({
      ...publicTheme(),
      currentVersion: { ...makeVersion(), isPublished: true, themeId: 'other-theme' },
    });
    await expect(service.findOneBySlug('thiep-cuoi')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.getPreviewBySlug('thiep-cuoi')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns preview with theme data, version, render schema and defaultData', async () => {
    const preview = await service.getPreviewBySlug('thiep-cuoi');
    expect(preview).toMatchObject({
      theme: { id: THEME_ID, price: 49000, currency: 'VND', isFree: false },
      version: { id: VERSION_ID, version: 1 },
      schema: { schemaVersion: 1, sections: validSchema().sections },
      data: validSchema().defaultData,
    });
  });

  it('identifies a free theme in its preview', async () => {
    mock.theme.findFirst.mockResolvedValue({ ...publicTheme(), price: new Prisma.Decimal(0) });
    await expect(service.getPreviewBySlug('thiep-cuoi')).resolves.toMatchObject({
      theme: { price: 0, isFree: true },
    });
  });

  it('returns 404 for an invalid stored preview schema', async () => {
    mock.theme.findFirst.mockResolvedValue({
      ...publicTheme(),
      currentVersion: { ...makeVersion(), isPublished: true, schema: {} },
    });
    await expect(service.getPreviewBySlug('thiep-cuoi')).rejects.toBeInstanceOf(NotFoundException);
  });
});
