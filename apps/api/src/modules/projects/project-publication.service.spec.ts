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
import { projectListSelect } from './constants/project-select.constant';
import { ProjectPublicationService } from './project-publication.service';
import { PROJECT_LIFETIME_MS } from './utils/project-expiration.util';

const userId = 'user-1';
const projectId = 'project-1';
const themeId = 'theme-1';
const versionId = 'version-1';
const updatedAt = new Date('2020-02-01T00:00:00.000Z');
const firstPublishedAt = new Date('2020-01-01T00:00:00.000Z');
const oldSlug = 'inv-existing-link';

function context() {
  return {
    id: projectId,
    themeId,
    themeVersionId: versionId,
    status: ProjectStatus.DRAFT as ProjectStatus,
    slug: null as string | null,
    publishedAt: null as Date | null,
    expiresAt: null as Date | null,
    updatedAt,
    data: { groomName: 'Minh', brideName: 'Linh' },
    theme: {
      price: new Prisma.Decimal(0),
      status: ThemeStatus.PUBLISHED as ThemeStatus,
      deletedAt: null as Date | null,
      category: {
        status: CategoryStatus.ACTIVE as CategoryStatus,
        deletedAt: null as Date | null,
      },
    },
    themeVersion: {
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
        defaultData: { groomName: 'Minh', brideName: 'Linh' },
      },
    },
  };
}

function previouslyPublished(status: ProjectStatus = ProjectStatus.PUBLISHED) {
  return { ...context(), status, slug: oldSlug, publishedAt: firstPublishedAt };
}

function metadata(
  status: ProjectStatus,
  slug: string | null = oldSlug,
  publishedAt: Date | null = firstPublishedAt,
) {
  return {
    id: projectId,
    themeId,
    themeVersionId: versionId,
    status,
    slug,
    publishedAt,
    expiresAt: null,
  };
}

function makeMock() {
  const tx = {
    project: { findFirst: jest.fn(), updateMany: jest.fn() },
  };
  const mock = {
    ...tx,
    $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    ),
  };
  return {
    mock,
    service: new ProjectPublicationService(mock as unknown as PrismaService),
  };
}

function knownPrismaError(code: string) {
  return new Prisma.PrismaClientKnownRequestError('Test Prisma conflict', {
    code,
    clientVersion: '6.19.3',
  });
}

describe('ProjectPublicationService', () => {
  let service: ProjectPublicationService;
  let mock: ReturnType<typeof makeMock>['mock'];

  beforeEach(() => {
    ({ service, mock } = makeMock());
    mock.project.findFirst.mockResolvedValue(context());
    mock.project.updateMany.mockResolvedValue({ count: 1 });
  });

  it('publishes a free draft, generates a slug, sets first publishedAt and never updates the version or data', async () => {
    mock.project.findFirst
      .mockResolvedValueOnce(context())
      .mockResolvedValueOnce(metadata(ProjectStatus.PUBLISHED));

    const result = await service.publish(userId, projectId);
    expect(result.project.status).toBe(ProjectStatus.PUBLISHED);
    expect(mock.project.findFirst).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: { id: projectId, userId },
      }),
    );
    expect(mock.project.updateMany).toHaveBeenCalledWith({
      where: {
        id: projectId,
        userId,
        status: ProjectStatus.DRAFT,
        themeVersionId: versionId,
        updatedAt,
        slug: null,
        publishedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
      },
      data: {
        status: ProjectStatus.PUBLISHED,
        slug: expect.stringMatching(/^inv-[a-f0-9]{32}$/),
        publishedAt: expect.any(Date),
        expiresAt: expect.any(Date),
      },
    });
    const written = mock.project.updateMany.mock.calls[0][0].data;
    expect(written.expiresAt.getTime() - written.publishedAt.getTime()).toBe(
      PROJECT_LIFETIME_MS,
    );
    expect(mock.project.findFirst).toHaveBeenNthCalledWith(2, {
      where: { id: projectId, userId },
      select: projectListSelect,
    });
    expect(mock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
  });

  it('rejects a paid theme before any write even if the project was created earlier', async () => {
    const value = context();
    value.theme.price = new Prisma.Decimal(49000);
    mock.project.findFirst.mockResolvedValueOnce(value);
    await expect(service.publish(userId, projectId)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('republishes using the old slug and original publishedAt', async () => {
    const expiresAt = new Date(Date.now() + PROJECT_LIFETIME_MS);
    mock.project.findFirst
      .mockResolvedValueOnce({
        ...previouslyPublished(ProjectStatus.UNPUBLISHED),
        expiresAt,
      })
      .mockResolvedValueOnce(metadata(ProjectStatus.PUBLISHED));
    await service.publish(userId, projectId);
    expect(mock.project.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: ProjectStatus.UNPUBLISHED,
          slug: oldSlug,
        }),
        data: {
          status: ProjectStatus.PUBLISHED,
          slug: oldSlug,
          publishedAt: firstPublishedAt,
          expiresAt,
        },
      }),
    );
  });

  it('does not regrant or rewrite an already-published project if the theme price/status changes', async () => {
    const value = previouslyPublished();
    value.theme.price = new Prisma.Decimal(49000);
    value.theme.status = ThemeStatus.ARCHIVED;
    mock.project.findFirst
      .mockResolvedValueOnce(value)
      .mockResolvedValueOnce(metadata(ProjectStatus.PUBLISHED));
    await expect(service.publish(userId, projectId)).resolves.toMatchObject({
      project: {
        status: ProjectStatus.PUBLISHED,
        slug: oldSlug,
        publishedAt: firstPublishedAt,
      },
    });
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('rejects republishing when a formerly free theme is now paid', async () => {
    const value = previouslyPublished(ProjectStatus.UNPUBLISHED);
    value.theme.price = new Prisma.Decimal(29000);
    mock.project.findFirst.mockResolvedValueOnce(value);
    await expect(service.publish(userId, projectId)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it.each([ThemeStatus.DRAFT, ThemeStatus.ARCHIVED])(
    'rejects new publication when theme is %s',
    async (status) => {
      const value = context();
      value.theme.status = status;
      mock.project.findFirst.mockResolvedValueOnce(value);
      await expect(service.publish(userId, projectId)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(mock.project.updateMany).not.toHaveBeenCalled();
    },
  );

  it('rejects inactive or soft-deleted categories/themes', async () => {
    for (const value of [
      {
        ...context(),
        theme: {
          ...context().theme,
          category: { status: CategoryStatus.INACTIVE, deletedAt: null },
        },
      },
      {
        ...context(),
        theme: {
          ...context().theme,
          category: { status: CategoryStatus.ACTIVE, deletedAt: new Date() },
        },
      },
      { ...context(), theme: { ...context().theme, deletedAt: new Date() } },
    ]) {
      mock.project.findFirst.mockResolvedValueOnce(value);
      await expect(service.publish(userId, projectId)).rejects.toBeInstanceOf(
        ConflictException,
      );
    }
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('uses the pinned version, rejecting an unpublished/cross-theme version', async () => {
    for (const value of [
      {
        ...context(),
        themeVersion: { ...context().themeVersion, isPublished: false },
      },
      {
        ...context(),
        themeVersion: { ...context().themeVersion, themeId: 'another-theme' },
      },
    ]) {
      mock.project.findFirst.mockResolvedValueOnce(value);
      await expect(service.publish(userId, projectId)).rejects.toBeInstanceOf(
        ConflictException,
      );
    }
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('rejects invalid saved schema and unsafe project data', async () => {
    mock.project.findFirst.mockResolvedValueOnce({
      ...context(),
      themeVersion: { ...context().themeVersion, schema: {} },
    });
    await expect(service.publish(userId, projectId)).rejects.toBeInstanceOf(
      ConflictException,
    );
    mock.project.findFirst.mockResolvedValueOnce({
      ...context(),
      data: { image: 'javascript:alert(1)' },
    });
    await expect(service.publish(userId, projectId)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('rejects expired status or a past expiresAt without extending it', async () => {
    mock.project.findFirst.mockResolvedValueOnce({
      ...context(),
      status: ProjectStatus.EXPIRED,
    });
    await expect(service.publish(userId, projectId)).rejects.toBeInstanceOf(
      ConflictException,
    );
    mock.project.findFirst.mockResolvedValueOnce({
      ...previouslyPublished(ProjectStatus.UNPUBLISHED),
      expiresAt: new Date(Date.now() - 60_000),
    });
    await expect(service.publish(userId, projectId)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('does not extend a legacy publication on republish before explicit backfill', async () => {
    mock.project.findFirst
      .mockResolvedValueOnce(previouslyPublished(ProjectStatus.UNPUBLISHED))
      .mockResolvedValueOnce(metadata(ProjectStatus.PUBLISHED));
    await service.publish(userId, projectId);
    expect(mock.project.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ expiresAt: null }),
      }),
    );
  });

  it('rejects unpublish after the expiry boundary even before the sweep', async () => {
    mock.project.findFirst.mockResolvedValueOnce({
      status: ProjectStatus.PUBLISHED,
      updatedAt,
      expiresAt: new Date(0),
    });
    await expect(service.unpublish(userId, projectId)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('does not repair an inconsistent historic slug by silently generating a new one', async () => {
    mock.project.findFirst.mockResolvedValueOnce({
      ...previouslyPublished(ProjectStatus.UNPUBLISHED),
      slug: null,
    });
    await expect(service.publish(userId, projectId)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('returns 404 for non-owned or missing projects for both actions', async () => {
    mock.project.findFirst.mockResolvedValue(null);
    await expect(
      service.publish('other-user', projectId),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.unpublish('other-user', projectId),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(mock.project.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: projectId, userId: 'other-user' },
      }),
    );
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('will not query Prisma with a missing owner', async () => {
    await expect(
      service.publish(undefined as unknown as string, projectId),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.unpublish('', projectId)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(mock.$transaction).not.toHaveBeenCalled();
  });

  it('allows hiding live projects without checking the price or revalidating theme data', async () => {
    mock.project.findFirst
      .mockResolvedValueOnce({
        id: projectId,
        status: ProjectStatus.PUBLISHED,
        updatedAt,
        expiresAt: null,
      })
      .mockResolvedValueOnce(metadata(ProjectStatus.UNPUBLISHED));

    await expect(service.unpublish(userId, projectId)).resolves.toMatchObject({
      project: {
        status: ProjectStatus.UNPUBLISHED,
        slug: oldSlug,
        publishedAt: firstPublishedAt,
      },
    });
    expect(mock.project.updateMany).toHaveBeenCalledWith({
      where: {
        id: projectId,
        userId,
        status: ProjectStatus.PUBLISHED,
        updatedAt,
        OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
      },
      data: { status: ProjectStatus.UNPUBLISHED },
    });
  });

  it('is idempotent when unpublishing an already unpublished project', async () => {
    mock.project.findFirst
      .mockResolvedValueOnce({
        status: ProjectStatus.UNPUBLISHED,
        updatedAt,
        expiresAt: null,
      })
      .mockResolvedValueOnce(metadata(ProjectStatus.UNPUBLISHED));
    await service.unpublish(userId, projectId);
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it.each([ProjectStatus.DRAFT, ProjectStatus.EXPIRED])(
    'does not unpublish %s projects',
    async (status) => {
      mock.project.findFirst.mockResolvedValueOnce({
        status,
        updatedAt,
        expiresAt: null,
      });
      await expect(service.unpublish(userId, projectId)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(mock.project.updateMany).not.toHaveBeenCalled();
    },
  );

  it('returns conflict when a concurrent write invalidates the guarded publication', async () => {
    mock.project.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.publish(userId, projectId)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(mock.project.findFirst).toHaveBeenCalledTimes(1);
  });

  it('returns conflict when a concurrent unpublish write affects no row', async () => {
    mock.project.findFirst.mockResolvedValueOnce({
      status: ProjectStatus.PUBLISHED,
      updatedAt,
      expiresAt: null,
    });
    mock.project.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.unpublish(userId, projectId)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it.each(['P2002', 'P2034'])('maps Prisma %s to conflict', async (code) => {
    mock.project.updateMany.mockRejectedValue(knownPrismaError(code));
    await expect(service.publish(userId, projectId)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
