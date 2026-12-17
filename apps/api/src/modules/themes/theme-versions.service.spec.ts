import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma, ThemeStatus } from '@prisma/client';
import { ThemeVersionsService } from './theme-versions.service';
import {
  THEME_ID, VERSION_ID, createPrismaMock, knownPrismaError,
  makeTheme, makeVersion, validSchema,
} from '../../../test/helpers/theme-test.factory';

describe('ThemeVersionsService', () => {
  let service: ThemeVersionsService;
  let mock: ReturnType<typeof createPrismaMock>['mock'];

  const guardedWhere = {
    id: VERSION_ID,
    themeId: THEME_ID,
    isPublished: false,
    currentFor: { none: {} },
    projects: { none: {} },
    theme: { deletedAt: null, status: { not: ThemeStatus.ARCHIVED } },
  };

  beforeEach(() => {
    const fixture = createPrismaMock();
    mock = fixture.mock;
    service = new ThemeVersionsService(fixture.prisma);
    mock.theme.findFirst.mockResolvedValue(makeTheme());
    mock.themeVersion.findFirst.mockResolvedValue(makeVersion());
    mock.themeVersion.updateMany.mockResolvedValue({ count: 1 });
    mock.themeVersion.deleteMany.mockResolvedValue({ count: 1 });
    mock.themeVersion.create.mockResolvedValue(makeVersion());
  });

  describe('create', () => {
    it('creates version 1 when none exists', async () => {
      mock.themeVersion.findFirst.mockResolvedValue(null);
      await expect(service.create(THEME_ID, { schema: validSchema() })).resolves.toEqual(makeVersion());
      expect(mock.themeVersion.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            themeId: THEME_ID, version: 1, name: 'Version 1',
            schema: validSchema(), styles: Prisma.DbNull, isPublished: false,
          }),
        }),
      );
      expect(mock.$transaction).toHaveBeenCalledWith(
        expect.any(Function),
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    });
    it('increments the latest version number', async () => {
      mock.themeVersion.findFirst.mockResolvedValue({ version: 4 });
      await service.create(THEME_ID, { name: '  V5  ', schema: validSchema() });
      expect(mock.themeVersion.findFirst).toHaveBeenCalledWith({
        where: { themeId: THEME_ID }, orderBy: { version: 'desc' }, select: { version: true },
      });
      expect(mock.themeVersion.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ version: 5, name: 'V5' }) }),
      );
    });
    it('rejects malformed schema before a transaction', async () => {
      await expect(service.create(THEME_ID, { schema: { schemaVersion: 1, sections: [], defaultData: {} } })).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.$transaction).not.toHaveBeenCalled();
    });
    it('rejects creation for archived themes', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...makeTheme(), status: ThemeStatus.ARCHIVED });
      await expect(service.create(THEME_ID, { schema: validSchema() })).rejects.toBeInstanceOf(ConflictException);
      expect(mock.themeVersion.create).not.toHaveBeenCalled();
    });
    it('returns 404 for a missing theme', async () => {
      mock.theme.findFirst.mockResolvedValue(null);
      await expect(service.create(THEME_ID, { schema: validSchema() })).rejects.toBeInstanceOf(NotFoundException);
    });
    it.each(['P2002', 'P2034'])('returns 409 on %s', async (code) => {
      mock.themeVersion.create.mockRejectedValue(knownPrismaError(code));
      await expect(service.create(THEME_ID, { schema: validSchema() })).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('read', () => {
    it('returns editing flags for an unused draft', async () => {
      await expect(service.findOne(THEME_ID, VERSION_ID)).resolves.toMatchObject({
        id: VERSION_ID, isCurrent: false, canEdit: true, canDelete: true,
      });
      expect(mock.themeVersion.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: VERSION_ID, themeId: THEME_ID, theme: { deletedAt: null } } }),
      );
    });
    it('returns non-editable flags for archived themes', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...makeTheme(), status: ThemeStatus.ARCHIVED });
      await expect(service.findOne(THEME_ID, VERSION_ID)).resolves.toMatchObject({ canEdit: false, canDelete: false });
    });
    it('lists current and draft versions with correct flags', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...makeTheme(), currentVersionId: VERSION_ID });
      mock.themeVersion.findMany.mockResolvedValue([
        { ...makeVersion(), isPublished: true, _count: { currentFor: 1, projects: 0 } },
        { ...makeVersion(), id: 'version-2', version: 2 },
      ]);
      await expect(service.findAll(THEME_ID)).resolves.toMatchObject({
        items: [
          { id: VERSION_ID, isCurrent: true, canEdit: false, canDelete: false },
          { id: 'version-2', isCurrent: false, canEdit: true, canDelete: true },
        ],
        meta: { total: 2 },
      });
      expect(mock.$transaction).toHaveBeenCalledWith(
        expect.any(Function),
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    });
  });

  describe('update / remove', () => {
    it('updates only a draft that is not referenced', async () => {
      await service.update(THEME_ID, VERSION_ID, { name: '  New draft  ' });
      expect(mock.themeVersion.updateMany).toHaveBeenCalledWith({
        where: guardedWhere, data: { name: 'New draft' },
      });
      expect(mock.themeVersion.findFirst).toHaveBeenCalledTimes(2);
    });
    it('supports clearing styles with Prisma.DbNull', async () => {
      await service.update(THEME_ID, VERSION_ID, { styles: null });
      expect(mock.themeVersion.updateMany).toHaveBeenCalledWith({
        where: guardedWhere, data: { styles: Prisma.DbNull },
      });
    });
    it('rejects empty update', async () => {
      await expect(service.update(THEME_ID, VERSION_ID, {})).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.$transaction).not.toHaveBeenCalled();
    });
    it('rejects invalid schema during update', async () => {
      await expect(service.update(THEME_ID, VERSION_ID, { schema: { schemaVersion: 999, sections: [], defaultData: {} } })).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.themeVersion.updateMany).not.toHaveBeenCalled();
    });
    it('deletes only an unused draft', async () => {
      await expect(service.remove(THEME_ID, VERSION_ID)).resolves.toEqual({ message: 'Xóa phiên bản thành công' });
      expect(mock.themeVersion.deleteMany).toHaveBeenCalledWith({ where: guardedWhere });
    });
    it.each([
      ['published', true, 0, 0],
      ['current', false, 1, 0],
      ['used by project', false, 0, 1],
    ] as const)('protects %s versions from update and deletion', async (_label, isPublished, currentFor, projects) => {
      mock.themeVersion.findFirst.mockResolvedValue({ ...makeVersion(), isPublished, _count: { currentFor, projects } });
      await expect(service.update(THEME_ID, VERSION_ID, { name: 'New' })).rejects.toBeInstanceOf(ConflictException);
      await expect(service.remove(THEME_ID, VERSION_ID)).rejects.toBeInstanceOf(ConflictException);
      expect(mock.themeVersion.updateMany).not.toHaveBeenCalled();
      expect(mock.themeVersion.deleteMany).not.toHaveBeenCalled();
    });
    it('rejects writes to versions of an archived theme', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...makeTheme(), status: ThemeStatus.ARCHIVED });
      await expect(service.update(THEME_ID, VERSION_ID, { name: 'New' })).rejects.toBeInstanceOf(ConflictException);
      await expect(service.remove(THEME_ID, VERSION_ID)).rejects.toBeInstanceOf(ConflictException);
      expect(mock.themeVersion.updateMany).not.toHaveBeenCalled();
      expect(mock.themeVersion.deleteMany).not.toHaveBeenCalled();
    });
    it('rejects version IDs outside the current theme', async () => {
      mock.themeVersion.findFirst.mockResolvedValue(null);
      await expect(service.update(THEME_ID, 'other-version', { name: 'New' })).rejects.toBeInstanceOf(NotFoundException);
      expect(mock.themeVersion.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'other-version', themeId: THEME_ID, theme: { deletedAt: null } } }),
      );
      expect(mock.themeVersion.updateMany).not.toHaveBeenCalled();
    });
    it('returns 409 if an update or delete affects zero rows', async () => {
      mock.themeVersion.updateMany.mockResolvedValue({ count: 0 });
      mock.themeVersion.deleteMany.mockResolvedValue({ count: 0 });
      await expect(service.update(THEME_ID, VERSION_ID, { name: 'New' })).rejects.toBeInstanceOf(ConflictException);
      await expect(service.remove(THEME_ID, VERSION_ID)).rejects.toBeInstanceOf(ConflictException);
    });
  });
});
