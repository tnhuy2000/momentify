import {
  BadRequestException,
  ConflictException,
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
import { ProjectsService } from './projects.service';

const userId = 'user-1';
const projectId = 'project-1';
const themeId = 'theme-1';
const versionId = 'version-1';

function setup() {
  const tx = {
    theme: { findFirst: jest.fn() },
    project: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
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
  const service = new ProjectsService(mock as unknown as PrismaService);
  return { service, mock };
}

function detail() {
  return {
    id: projectId,
    themeId,
    themeVersionId: versionId,
    name: 'Thiệp cưới',
    status: ProjectStatus.DRAFT,
    slug: null,
    publishedAt: null,
    expiresAt: null as Date | null,
    data: { brideName: 'Linh' },
    themeVersion: { id: versionId, themeId, isPublished: true },
  };
}

function availableTheme() {
  return {
    id: themeId,
    currentVersionId: versionId,
    currentVersion: {
      id: versionId,
      themeId,
      isPublished: true,
      styles: null,
      schema: {
        schemaVersion: 1,
        sections: [
          { id: 'hero', type: 'wedding-hero' },
          { id: 'event', type: 'event-info' },
        ],
        defaultData: { brideName: 'Linh' },
      },
    },
  };
}

const dto = { themeId, name: '  Thiệp cưới  ' };

describe('ProjectsService', () => {
  let service: ProjectsService;
  let mock: ReturnType<typeof setup>['mock'];

  beforeEach(() => {
    ({ service, mock } = setup());
    mock.theme.findFirst.mockResolvedValue(availableTheme());
    mock.project.create.mockResolvedValue(detail());
    mock.project.findFirst.mockResolvedValue(detail());
    mock.project.updateMany.mockResolvedValue({ count: 1 });
    mock.project.deleteMany.mockResolvedValue({ count: 1 });
  });

  it('creates a private draft pinned to the published current version', async () => {
    await expect(service.create(userId, dto)).resolves.toMatchObject(detail());
    expect(mock.theme.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: themeId,
          deletedAt: null,
          status: ThemeStatus.PUBLISHED,
          category: { is: { status: CategoryStatus.ACTIVE, deletedAt: null } },
          currentVersionId: { not: null },
          currentVersion: { is: { isPublished: true } },
        },
      }),
    );
    expect(mock.project.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          userId,
          themeId,
          themeVersionId: versionId,
          name: 'Thiệp cưới',
          data: { brideName: 'Linh' },
          status: ProjectStatus.DRAFT,
          slug: null,
          publishedAt: null,
          expiresAt: null,
        },
      }),
    );
    expect(mock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
  });

  it('rejects unavailable themes', async () => {
    mock.theme.findFirst.mockResolvedValue(null);
    await expect(service.create(userId, dto)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(mock.project.create).not.toHaveBeenCalled();
  });

  it('rejects a current version from another theme', async () => {
    const theme = availableTheme();
    theme.currentVersion.themeId = 'other-theme';
    mock.theme.findFirst.mockResolvedValue(theme);
    await expect(service.create(userId, dto)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(mock.project.create).not.toHaveBeenCalled();
  });

  it('blocks missing user identity before any query', async () => {
    await expect(
      service.findOne(undefined as unknown as string, projectId),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(mock.project.findFirst).not.toHaveBeenCalled();
  });

  it('checks ownership when reading project detail', async () => {
    mock.project.findFirst.mockResolvedValue(null);
    await expect(
      service.findOne('another-user', projectId),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(mock.project.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: projectId, userId: 'another-user' },
      }),
    );
  });

  it('paginates only the authenticated user projects and does not load data blobs', async () => {
    mock.project.findMany.mockResolvedValue([detail()]);
    mock.project.count.mockResolvedValue(11);
    const result = await service.findAllMine(userId, {
      page: 2,
      limit: 10,
      status: ProjectStatus.DRAFT,
    });
    expect(result.meta).toEqual({
      page: 2,
      limit: 10,
      total: 11,
      totalPages: 2,
      hasNextPage: false,
      hasPreviousPage: true,
    });
    expect(mock.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId, AND: [{ status: ProjectStatus.DRAFT }] },
        skip: 10,
        take: 10,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      }),
    );
    const select = mock.project.findMany.mock.calls[0][0].select;
    expect(select).not.toHaveProperty('data');
    expect(select.themeVersion.select).not.toHaveProperty('schema');
  });

  it('replaces project data and scopes the write by owner and status', async () => {
    const next = { brideName: 'An', groomName: 'Minh' };
    await service.update(userId, projectId, { data: next });
    expect(mock.project.updateMany).toHaveBeenCalledWith({
      where: {
        id: projectId,
        userId,
        status: { in: [ProjectStatus.DRAFT, ProjectStatus.UNPUBLISHED] },
        OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
      },
      data: { data: next },
    });
  });

  it('maps elapsed published projects to EXPIRED on detail and list', async () => {
    const expired = {
      ...detail(),
      status: ProjectStatus.PUBLISHED,
      expiresAt: new Date(0),
    };
    mock.project.findFirst.mockResolvedValue(expired);
    await expect(service.findOne(userId, projectId)).resolves.toMatchObject({
      status: ProjectStatus.EXPIRED,
    });
    mock.project.findMany.mockResolvedValue([expired]);
    mock.project.count.mockResolvedValue(1);
    const result = await service.findAllMine(userId, {
      page: 1,
      limit: 10,
      status: ProjectStatus.EXPIRED,
    });
    expect(result.items[0].status).toBe(ProjectStatus.EXPIRED);
    expect(mock.project.count).toHaveBeenCalledWith({
      where: {
        userId,
        AND: [
          {
            OR: [
              { status: ProjectStatus.EXPIRED },
              {
                status: {
                  in: [ProjectStatus.PUBLISHED, ProjectStatus.UNPUBLISHED],
                },
                expiresAt: { lte: expect.any(Date) },
              },
            ],
          },
        ],
      },
    });
  });

  it('rejects editing a time-expired unpublished project even before the sweep', async () => {
    mock.project.findFirst.mockResolvedValue({
      ...detail(),
      status: ProjectStatus.UNPUBLISHED,
      expiresAt: new Date(0),
    });
    await expect(
      service.update(userId, projectId, { name: 'New' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('rejects an update owned by another user without writing', async () => {
    mock.project.findFirst.mockResolvedValue(null);
    await expect(
      service.update('other-user', projectId, { name: 'New' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it.each([ProjectStatus.PUBLISHED, ProjectStatus.EXPIRED])(
    'rejects updates in %s',
    async (status) => {
      mock.project.findFirst.mockResolvedValue({ ...detail(), status });
      await expect(
        service.update(userId, projectId, { name: 'New' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(mock.project.updateMany).not.toHaveBeenCalled();
    },
  );

  it('rejects an empty update or unsafe JSON before writing', async () => {
    await expect(service.update(userId, projectId, {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.update(userId, projectId, {
        data: { image: 'javascript:alert(1)' },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(mock.$transaction).not.toHaveBeenCalled();
  });

  it('returns conflict when guarded update affects zero rows', async () => {
    mock.project.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.update(userId, projectId, { name: 'New' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('hard-deletes only a pristine draft owned by the user', async () => {
    mock.project.findFirst.mockResolvedValue({
      ...detail(),
      _count: { guests: 0, orderItems: 0 },
    });
    await expect(service.remove(userId, projectId)).resolves.toEqual({
      message: 'Xóa thiệp thành công',
    });
    expect(mock.project.deleteMany).toHaveBeenCalledWith({
      where: {
        id: projectId,
        userId,
        status: ProjectStatus.DRAFT,
        publishedAt: null,
        guests: { none: {} },
        orderItems: { none: {} },
      },
    });
  });

  it('deletes a never-published draft with a reserved custom slug', async () => {
    mock.project.findFirst.mockResolvedValue({
      ...detail(),
      slug: 'minh-va-linh',
      _count: { guests: 0, orderItems: 0 },
    });
    await expect(service.remove(userId, projectId)).resolves.toEqual({
      message: 'Xóa thiệp thành công',
    });
    expect(mock.project.deleteMany).toHaveBeenCalledWith({
      where: {
        id: projectId,
        userId,
        status: ProjectStatus.DRAFT,
        publishedAt: null,
        guests: { none: {} },
        orderItems: { none: {} },
      },
    });
  });

  it('rejects a missing or non-owned project before deleting', async () => {
    mock.project.findFirst.mockResolvedValue(null);
    await expect(
      service.remove('other-user', projectId),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(mock.project.deleteMany).not.toHaveBeenCalled();
  });

  it.each([
    {
      ...detail(),
      status: ProjectStatus.PUBLISHED,
      _count: { guests: 0, orderItems: 0 },
    },
    {
      ...detail(),
      slug: 'old-link',
      publishedAt: new Date('2026-01-01T00:00:00Z'),
      _count: { guests: 0, orderItems: 0 },
    },
    { ...detail(), _count: { guests: 1, orderItems: 0 } },
    { ...detail(), _count: { guests: 0, orderItems: 1 } },
  ])('rejects deleting published/referenced projects %#', async (project) => {
    mock.project.findFirst.mockResolvedValue(project);
    await expect(service.remove(userId, projectId)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(mock.project.deleteMany).not.toHaveBeenCalled();
  });

  it('returns conflict when guarded delete affects zero rows', async () => {
    mock.project.findFirst.mockResolvedValue({
      ...detail(),
      _count: { guests: 0, orderItems: 0 },
    });
    mock.project.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.remove(userId, projectId)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
