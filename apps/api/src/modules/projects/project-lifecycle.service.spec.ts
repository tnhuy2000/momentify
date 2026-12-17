import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  CategoryStatus,
  Prisma,
  ProjectStatus,
  ThemeStatus,
} from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import { ProjectLifecycleService } from './project-lifecycle.service';
import { PROJECT_LIFETIME_MS } from './utils/project-expiration.util';

const userId = 'user-1';
const id = 'project-1';
const originalExpiry = new Date(0);
const publishedAt = new Date('2020-01-01T00:00:00Z');
const updatedAt = new Date('2020-02-01T00:00:00Z');
function expired() {
  return {
    id,
    slug: 'minh-va-linh',
    status: ProjectStatus.EXPIRED as ProjectStatus,
    publishedAt: publishedAt as Date | null,
    expiresAt: originalExpiry as Date | null,
    updatedAt,
    themeId: 'theme-1',
    themeVersionId: 'version-1',
    theme: {
      price: new Prisma.Decimal(0),
      status: ThemeStatus.PUBLISHED as ThemeStatus,
      deletedAt: null as Date | null,
      category: {
        status: CategoryStatus.ACTIVE as CategoryStatus,
        deletedAt: null as Date | null,
      },
    },
    themeVersion: { id: 'version-1', themeId: 'theme-1', isPublished: true },
  };
}

function setup() {
  const tx = { project: { findFirst: jest.fn(), updateMany: jest.fn() } };
  const mock = {
    ...tx,
    $transaction: jest.fn(async (fn: (db: typeof tx) => unknown) => fn(tx)),
  };
  return {
    mock,
    service: new ProjectLifecycleService(mock as unknown as PrismaService),
  };
}

describe('ProjectLifecycleService', () => {
  let service: ProjectLifecycleService;
  let mock: ReturnType<typeof setup>['mock'];
  beforeEach(() => {
    ({ service, mock } = setup());
    mock.project.findFirst.mockResolvedValue(expired());
    mock.project.updateMany.mockResolvedValue({ count: 1 });
  });

  it('denies missing identity and non-owned project', async () => {
    await expect(service.renew('', id)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    mock.project.findFirst.mockResolvedValue(null);
    await expect(service.renew('other-user', id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.getLifecycle('other-user', id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(mock.project.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id, userId: 'other-user' } }),
    );
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('reports EXPIRED before background reconciliation', async () => {
    mock.project.findFirst.mockResolvedValue({
      ...expired(),
      status: ProjectStatus.PUBLISHED,
    });
    await expect(service.getLifecycle(userId, id)).resolves.toMatchObject({
      status: ProjectStatus.EXPIRED,
      remainingDays: 0,
      isExpired: true,
      canRenew: true,
      renewalDays: 90,
    });
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('reports legacy null expiration without renewing it', async () => {
    mock.project.findFirst.mockResolvedValue({
      ...expired(),
      status: ProjectStatus.PUBLISHED,
      expiresAt: null,
    });
    await expect(service.getLifecycle(userId, id)).resolves.toMatchObject({
      isExpired: false,
      remainingDays: null,
      canRenew: false,
    });
    await expect(service.renew(userId, id)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it.each([
    ProjectStatus.EXPIRED,
    ProjectStatus.PUBLISHED,
    ProjectStatus.UNPUBLISHED,
  ])(
    'renews an elapsed %s into UNPUBLISHED without changing slug/version',
    async (status) => {
      mock.project.findFirst.mockResolvedValue({ ...expired(), status });
      const before = Date.now();
      const result = await service.renew(userId, id);
      const after = Date.now();
      expect(result.project).toMatchObject({
        slug: 'minh-va-linh',
        status: ProjectStatus.UNPUBLISHED,
        publishedAt,
        remainingDays: 90,
        canRenew: false,
        isExpired: false,
      });
      const next = result.project.expiresAt!;
      expect(next.getTime()).toBeGreaterThanOrEqual(
        before + PROJECT_LIFETIME_MS,
      );
      expect(next.getTime()).toBeLessThanOrEqual(after + PROJECT_LIFETIME_MS);
      expect(mock.project.updateMany).toHaveBeenCalledWith({
        where: {
          id,
          userId,
          status,
          updatedAt,
          slug: 'minh-va-linh',
          publishedAt,
          themeVersionId: 'version-1',
          expiresAt: { equals: originalExpiry, lte: expect.any(Date) },
        },
        data: { status: ProjectStatus.UNPUBLISHED, expiresAt: next },
      });
      expect(mock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    },
  );

  it('cannot renew early or repeatedly extend an active period', async () => {
    mock.project.findFirst.mockResolvedValue({
      ...expired(),
      status: ProjectStatus.UNPUBLISHED,
      expiresAt: new Date(Date.now() + PROJECT_LIFETIME_MS),
    });
    await expect(service.renew(userId, id)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('denies paid renewal and reports canRenew=false', async () => {
    const p = expired();
    p.theme.price = new Prisma.Decimal(49000);
    mock.project.findFirst.mockResolvedValue(p);
    await expect(service.getLifecycle(userId, id)).resolves.toMatchObject({
      canRenew: false,
    });
    await expect(service.renew(userId, id)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    {
      ...expired(),
      theme: { ...expired().theme, status: ThemeStatus.ARCHIVED },
    },
    { ...expired(), publishedAt: null },
    { ...expired(), slug: '../bad' },
    {
      ...expired(),
      themeVersion: { ...expired().themeVersion, themeId: 'other-theme' },
    },
    {
      ...expired(),
      themeVersion: { ...expired().themeVersion, isPublished: false },
    },
    { ...expired(), status: ProjectStatus.DRAFT },
  ])('rejects an inconsistent or unavailable project %#', async (project) => {
    mock.project.findFirst.mockResolvedValue(project);
    await expect(service.renew(userId, id)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a race or conflicting DB update', async () => {
    mock.project.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.renew(userId, id)).rejects.toBeInstanceOf(
      ConflictException,
    );
    mock.project.updateMany.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Test conflict', {
        code: 'P2034',
        clientVersion: '6.19.3',
      }),
    );
    await expect(service.renew(userId, id)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('reconciles only due PUBLISHED/UNPUBLISHED without deleting data', async () => {
    const now = new Date();
    mock.project.updateMany.mockResolvedValue({ count: 3 });
    await expect(service.expireDueProjects(now)).resolves.toBe(3);
    expect(mock.project.updateMany).toHaveBeenCalledWith({
      where: {
        status: { in: [ProjectStatus.PUBLISHED, ProjectStatus.UNPUBLISHED] },
        expiresAt: { lte: now },
      },
      data: { status: ProjectStatus.EXPIRED },
    });
  });
});
