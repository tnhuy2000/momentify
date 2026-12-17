import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Prisma, ProjectStatus } from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import { ProjectSlugService } from './project-slug.service';

const userId = 'user-1';
const projectId = 'project-1';
const updatedAt = new Date('2026-01-01T00:00:00Z');
const publishedAt = new Date('2026-01-02T00:00:00Z');
const slug = 'minh-va-linh';

function draft() {
  return {
    id: projectId,
    themeId: 'theme-1',
    themeVersionId: 'version-1',
    status: ProjectStatus.DRAFT as ProjectStatus,
    slug: null as string | null,
    publishedAt: null as Date | null,
    expiresAt: null as Date | null,
    updatedAt,
    themeVersion: { id: 'version-1', themeId: 'theme-1', isPublished: true },
  };
}

function live() {
  return { ...draft(), status: ProjectStatus.PUBLISHED, slug, publishedAt };
}

function setup() {
  const tx = {
    project: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const mock = {
    ...tx,
    $transaction: jest.fn(async (operation: (client: typeof tx) => unknown) =>
      operation(tx),
    ),
  };
  const config = {
    get: jest.fn((key: string): string | undefined =>
      key === 'PUBLIC_INVITATION_ORIGIN' ? 'http://localhost:3000' : 'test',
    ),
  };
  return {
    mock,
    config,
    service: new ProjectSlugService(
      mock as unknown as PrismaService,
      config as unknown as ConfigService,
    ),
  };
}

describe('ProjectSlugService', () => {
  let service: ProjectSlugService;
  let mock: ReturnType<typeof setup>['mock'];
  let config: ReturnType<typeof setup>['config'];

  beforeEach(() => {
    ({ service, mock, config } = setup());
    mock.project.findFirst.mockResolvedValue(draft());
    mock.project.findUnique.mockResolvedValue(null);
    mock.project.updateMany.mockResolvedValue({ count: 1 });
  });

  it('normalizes and checks availability without writing or exposing owner', async () => {
    await expect(
      service.checkAvailability(userId, projectId, 'Minh và Linh'),
    ).resolves.toEqual({
      slug,
      available: true,
      isCurrent: false,
    });
    expect(mock.project.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: projectId, userId },
      }),
    );
    expect(mock.project.findUnique).toHaveBeenCalledWith({
      where: { slug },
      select: { id: true },
    });
    expect(mock.project.updateMany).not.toHaveBeenCalled();
    expect(mock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  });

  it('reports a slug used by another project as unavailable', async () => {
    mock.project.findUnique.mockResolvedValue({ id: 'other-project' });
    await expect(
      service.checkAvailability(userId, projectId, slug),
    ).resolves.toEqual({
      slug,
      available: false,
      isCurrent: false,
    });
  });

  it('reports its own current slug as available', async () => {
    mock.project.findFirst.mockResolvedValue({ ...draft(), slug });
    mock.project.findUnique.mockResolvedValue({ id: projectId });
    await expect(
      service.checkAvailability(userId, projectId, slug),
    ).resolves.toEqual({
      slug,
      available: true,
      isCurrent: true,
    });
  });

  it('reserves custom slug using guarded update in a serializable transaction', async () => {
    await expect(
      service.updateSlug(userId, projectId, 'Minh và Linh'),
    ).resolves.toMatchObject({
      projectId,
      slug,
      status: ProjectStatus.DRAFT,
      canChangeSlug: true,
      publicUrl: null,
    });
    expect(mock.project.updateMany).toHaveBeenCalledWith({
      where: {
        id: projectId,
        userId,
        status: ProjectStatus.DRAFT,
        publishedAt: null,
        slug: null,
        updatedAt,
      },
      data: { slug },
    });
    expect(mock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
  });

  it('can rename a never-published draft', async () => {
    mock.project.findFirst.mockResolvedValue({
      ...draft(),
      slug: 'old-draft-slug',
    });
    await service.updateSlug(userId, projectId, slug);
    expect(mock.project.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          slug: 'old-draft-slug',
          publishedAt: null,
        }),
        data: { slug },
      }),
    );
  });

  it('treats saving the current slug as a no-op', async () => {
    mock.project.findFirst.mockResolvedValue({ ...draft(), slug });
    await expect(
      service.updateSlug(userId, projectId, slug),
    ).resolves.toMatchObject({ slug });
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('returns conflict for slug taken by another project', async () => {
    mock.project.findUnique.mockResolvedValue({ id: 'other-project' });
    await expect(
      service.updateSlug(userId, projectId, slug),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ProjectStatus.PUBLISHED,
    ProjectStatus.UNPUBLISHED,
    ProjectStatus.EXPIRED,
  ])('locks slug in %s even when current slug is submitted', async (status) => {
    mock.project.findFirst.mockResolvedValue({ ...live(), status });
    await expect(
      service.checkAvailability(userId, projectId, slug),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.updateSlug(userId, projectId, slug),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('locks inconsistent draft that has previously been published', async () => {
    mock.project.findFirst.mockResolvedValue({ ...draft(), publishedAt });
    await expect(
      service.updateSlug(userId, projectId, slug),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('enforces owner-only for all three methods', async () => {
    mock.project.findFirst.mockResolvedValue(null);
    await expect(
      service.checkAvailability('other-user', projectId, slug),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.updateSlug('other-user', projectId, slug),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.getPublicUrl('other-user', projectId),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(mock.project.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: projectId, userId: 'other-user' },
      }),
    );
    expect(mock.project.findUnique).not.toHaveBeenCalled();
    expect(mock.project.updateMany).not.toHaveBeenCalled();
  });

  it('rejects missing identity, invalid id and invalid slug without DB query', async () => {
    await expect(service.getPublicUrl('', projectId)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(service.getPublicUrl(userId, ' ')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.updateSlug(userId, projectId, 'inv-reserved'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(mock.$transaction).not.toHaveBeenCalled();
    expect(mock.project.findFirst).not.toHaveBeenCalled();
  });

  it('handles a concurrent change before guarded update', async () => {
    mock.project.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.updateSlug(userId, projectId, slug),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it.each(['P2002', 'P2034'])('maps DB race %s to conflict', async (code) => {
    mock.project.updateMany.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Test conflict', {
        code,
        clientVersion: '6.19.3',
      }),
    );
    await expect(
      service.updateSlug(userId, projectId, slug),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('returns only public link metadata for a live, pinned version', async () => {
    mock.project.findFirst.mockResolvedValue(live());
    await expect(service.getPublicUrl(userId, projectId)).resolves.toEqual({
      projectId,
      slug,
      status: ProjectStatus.PUBLISHED,
      canChangeSlug: false,
      publicUrl: 'http://localhost:3000/i/minh-va-linh',
      publishedAt,
      expiresAt: null,
    });
  });

  it('supports an existing generated slug', async () => {
    const generated = 'inv-' + 'a'.repeat(32);
    mock.project.findFirst.mockResolvedValue({ ...live(), slug: generated });
    await expect(
      service.getPublicUrl(userId, projectId),
    ).resolves.toMatchObject({
      publicUrl: 'http://localhost:3000/i/' + generated,
    });
  });

  it.each([
    ProjectStatus.DRAFT,
    ProjectStatus.UNPUBLISHED,
    ProjectStatus.EXPIRED,
  ])('does not expose public URL in %s', async (status) => {
    mock.project.findFirst.mockResolvedValue({
      ...live(),
      status,
      publishedAt: status === ProjectStatus.DRAFT ? null : publishedAt,
    });
    await expect(
      service.getPublicUrl(userId, projectId),
    ).resolves.toMatchObject({
      publicUrl: null,
      canChangeSlug: status === ProjectStatus.DRAFT,
    });
    expect(config.get).not.toHaveBeenCalled();
  });

  it('returns no link for a past expiry even when status is still PUBLISHED', async () => {
    mock.project.findFirst.mockResolvedValue({
      ...live(),
      expiresAt: new Date(0),
    });
    await expect(
      service.getPublicUrl(userId, projectId),
    ).resolves.toMatchObject({
      publicUrl: null,
      status: ProjectStatus.EXPIRED,
    });
  });

  it('returns link if expiry is in the future', async () => {
    mock.project.findFirst.mockResolvedValue({
      ...live(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    await expect(
      service.getPublicUrl(userId, projectId),
    ).resolves.toMatchObject({
      publicUrl: 'http://localhost:3000/i/minh-va-linh',
    });
  });

  it.each([
    { slug: null },
    { slug: 'bad/slug' },
    { publishedAt: null },
    { themeVersion: { ...draft().themeVersion, themeId: 'other-theme' } },
    { themeVersion: { ...draft().themeVersion, id: 'other-version' } },
    { themeVersion: { ...draft().themeVersion, isPublished: false } },
  ])('does not issue a URL for corrupt publication %#', async (overrides) => {
    mock.project.findFirst.mockResolvedValue({ ...live(), ...overrides });
    await expect(
      service.getPublicUrl(userId, projectId),
    ).resolves.toMatchObject({ publicUrl: null });
  });

  it('reports a server configuration error if live URL has no configured origin', async () => {
    mock.project.findFirst.mockResolvedValue(live());
    config.get.mockReturnValue(undefined);
    await expect(
      service.getPublicUrl(userId, projectId),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});
