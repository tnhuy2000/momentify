import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { CategoryStatus, Prisma, ThemeStatus } from '@prisma/client';
import { ThemePublicationService } from './theme-publication.service';
import {
  THEME_ID, VERSION_ID, createPrismaMock, knownPrismaError, makeTheme, makeVersion,
} from '../../../test/helpers/theme-test.factory';

describe('ThemePublicationService', () => {
  let service: ThemePublicationService;
  let mock: ReturnType<typeof createPrismaMock>['mock'];

  const publishableTheme = () => ({
    ...makeTheme(),
    currentVersionId: VERSION_ID,
    currentVersion: { ...makeVersion(), isPublished: true },
  });

  beforeEach(() => {
    const fixture = createPrismaMock();
    mock = fixture.mock;
    service = new ThemePublicationService(fixture.prisma);
    mock.theme.findFirst.mockResolvedValue(makeTheme());
    mock.theme.findUniqueOrThrow.mockResolvedValue(makeTheme());
    mock.theme.update.mockResolvedValue({ ...makeTheme(), currentVersionId: VERSION_ID });
    mock.themeVersion.findFirst.mockResolvedValue(makeVersion());
    mock.themeVersion.updateMany.mockResolvedValue({ count: 1 });
  });

  describe('publishVersion', () => {
    it('publishes a valid draft and selects it as current', async () => {
      const published = { ...makeVersion(), isPublished: true };
      mock.themeVersion.findFirst
        .mockResolvedValueOnce(makeVersion())
        .mockResolvedValueOnce(published);
      await expect(service.publishVersion(THEME_ID, VERSION_ID)).resolves.toMatchObject({
        version: published, currentVersionId: VERSION_ID, isCurrent: true,
      });
      expect(mock.themeVersion.updateMany).toHaveBeenCalledWith({
        where: {
          id: VERSION_ID, themeId: THEME_ID, isPublished: false,
          projects: { none: {} }, currentFor: { none: {} },
          theme: { deletedAt: null, status: { not: ThemeStatus.ARCHIVED } },
        },
        data: { isPublished: true },
      });
      expect(mock.theme.update).toHaveBeenCalledWith(expect.objectContaining({ data: { currentVersionId: VERSION_ID } }));
      expect(mock.$transaction).toHaveBeenCalledWith(
        expect.any(Function),
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    });
    it('does not switch current version on repeated publication', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...makeTheme(), currentVersionId: 'version-newer' });
      mock.themeVersion.findFirst.mockResolvedValue({ ...makeVersion(), isPublished: true });
      await expect(service.publishVersion(THEME_ID, VERSION_ID)).resolves.toMatchObject({
        currentVersionId: 'version-newer', isCurrent: false,
      });
      expect(mock.themeVersion.updateMany).not.toHaveBeenCalled();
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('rejects malformed stored schema', async () => {
      mock.themeVersion.findFirst.mockResolvedValue({ ...makeVersion(), schema: {} });
      await expect(service.publishVersion(THEME_ID, VERSION_ID)).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.themeVersion.updateMany).not.toHaveBeenCalled();
    });
    it('rejects an inconsistent draft with project references', async () => {
      mock.themeVersion.findFirst.mockResolvedValue({ ...makeVersion(), _count: { currentFor: 0, projects: 1 } });
      await expect(service.publishVersion(THEME_ID, VERSION_ID)).rejects.toBeInstanceOf(ConflictException);
      expect(mock.themeVersion.updateMany).not.toHaveBeenCalled();
    });
    it('rejects publication when the guard matches zero rows', async () => {
      mock.themeVersion.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.publishVersion(THEME_ID, VERSION_ID)).rejects.toBeInstanceOf(ConflictException);
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('rejects publication for archived themes', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...makeTheme(), status: ThemeStatus.ARCHIVED });
      await expect(service.publishVersion(THEME_ID, VERSION_ID)).rejects.toBeInstanceOf(ConflictException);
      expect(mock.themeVersion.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('activateVersion', () => {
    it('activates an already published version', async () => {
      mock.themeVersion.findFirst.mockResolvedValue({ ...makeVersion(), isPublished: true });
      await service.activateVersion(THEME_ID, VERSION_ID);
      expect(mock.theme.update).toHaveBeenCalledWith(expect.objectContaining({ data: { currentVersionId: VERSION_ID } }));
      expect(mock.themeVersion.updateMany).not.toHaveBeenCalled();
    });
    it('rejects activation of a draft', async () => {
      await expect(service.activateVersion(THEME_ID, VERSION_ID)).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('returns idempotently if already current', async () => {
      mock.theme.findFirst.mockResolvedValue(publishableTheme());
      mock.themeVersion.findFirst.mockResolvedValue({ ...makeVersion(), isPublished: true });
      await service.activateVersion(THEME_ID, VERSION_ID);
      expect(mock.theme.findUniqueOrThrow).toHaveBeenCalled();
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('rejects a version from another theme', async () => {
      mock.themeVersion.findFirst.mockResolvedValue(null);
      await expect(service.activateVersion(THEME_ID, 'other-version')).rejects.toBeInstanceOf(NotFoundException);
      expect(mock.themeVersion.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'other-version', themeId: THEME_ID, theme: { deletedAt: null } },
      }));
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
  });

  describe('publishTheme', () => {
    beforeEach(() => {
      mock.theme.findFirst.mockResolvedValue(publishableTheme());
    });

    it('publishes a draft with valid pricing, category and current version', async () => {
      mock.theme.update.mockResolvedValue({ ...publishableTheme(), status: ThemeStatus.PUBLISHED });
      await expect(service.publishTheme(THEME_ID)).resolves.toMatchObject({ theme: { status: ThemeStatus.PUBLISHED } });
      expect(mock.theme.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: THEME_ID, deletedAt: null, status: ThemeStatus.DRAFT, currentVersionId: VERSION_ID },
        data: { status: ThemeStatus.PUBLISHED },
      }));
    });
    it('rejects missing current version', async () => {
      mock.theme.findFirst.mockResolvedValue(makeTheme());
      await expect(service.publishTheme(THEME_ID)).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('rejects an unpublished current version', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...publishableTheme(), currentVersion: makeVersion() });
      await expect(service.publishTheme(THEME_ID)).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('rejects a current version from another theme', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...publishableTheme(), currentVersion: { ...makeVersion(), isPublished: true, themeId: 'other-theme' } });
      await expect(service.publishTheme(THEME_ID)).rejects.toBeInstanceOf(ConflictException);
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('rejects inactive category', async () => {
      const theme = publishableTheme();
      theme.category.status = CategoryStatus.INACTIVE;
      mock.theme.findFirst.mockResolvedValue(theme);
      await expect(service.publishTheme(THEME_ID)).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('rejects deleted category', async () => {
      const theme = publishableTheme();
      theme.category.deletedAt = new Date();
      mock.theme.findFirst.mockResolvedValue(theme);
      await expect(service.publishTheme(THEME_ID)).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('rejects invalid compareAtPrice', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...publishableTheme(), compareAtPrice: new Prisma.Decimal(1) });
      await expect(service.publishTheme(THEME_ID)).rejects.toBeInstanceOf(BadRequestException);
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('returns idempotently if already published', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...publishableTheme(), status: ThemeStatus.PUBLISHED });
      await service.publishTheme(THEME_ID);
      expect(mock.theme.findUniqueOrThrow).toHaveBeenCalled();
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('maps serialization failure to 409', async () => {
      mock.theme.update.mockRejectedValue(knownPrismaError('P2034'));
      await expect(service.publishTheme(THEME_ID)).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('unpublishTheme and archiveTheme', () => {
    it('unpublishes a published theme without deleting its current version', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...publishableTheme(), status: ThemeStatus.PUBLISHED });
      await service.unpublishTheme(THEME_ID);
      expect(mock.theme.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: THEME_ID, deletedAt: null, status: ThemeStatus.PUBLISHED },
        data: { status: ThemeStatus.DRAFT },
      }));
    });
    it('does not update a theme already in draft', async () => {
      await service.unpublishTheme(THEME_ID);
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('rejects unpublishing an archived theme', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...makeTheme(), status: ThemeStatus.ARCHIVED });
      await expect(service.unpublishTheme(THEME_ID)).rejects.toBeInstanceOf(ConflictException);
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
    it('archives a theme without deleting data', async () => {
      await service.archiveTheme(THEME_ID);
      expect(mock.theme.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: THEME_ID, deletedAt: null, status: { in: [ThemeStatus.DRAFT, ThemeStatus.PUBLISHED] } },
        data: { status: ThemeStatus.ARCHIVED },
      }));
    });
    it('returns idempotently if already archived', async () => {
      mock.theme.findFirst.mockResolvedValue({ ...makeTheme(), status: ThemeStatus.ARCHIVED });
      await service.archiveTheme(THEME_ID);
      expect(mock.theme.findUniqueOrThrow).toHaveBeenCalled();
      expect(mock.theme.update).not.toHaveBeenCalled();
    });
  });
});
