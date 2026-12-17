import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
  ConflictException,
  HttpException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Prisma, ProjectStatus } from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import { ProjectsService } from './projects.service';
import { ProjectPublicationService } from './project-publication.service';
import { ProjectSlugService } from './project-slug.service';
import { ProjectLifecycleService } from './project-lifecycle.service';
import type { CreateProjectDto } from './dto/create-project.dto';
import type { UpdateProjectDto } from './dto/update-project.dto';
import type { QueryProjectsDto } from './dto/query-projects.dto';

const owner = 'user-a';
const other = 'user-b';
const id = 'project-a';
const validCreate = { name: 'Thiệp cưới', themeId: 'theme-1' };
const validUpdate = { name: 'Tên mới' };
const validQuery = { page: 1, limit: 10 };

function setup() {
  const tx = {
    theme: { findFirst: jest.fn() },
    project: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
  };
  const mock = {
    ...tx,
    $transaction: jest.fn(
      async (operation: ((db: typeof tx) => unknown) | unknown[]) =>
        typeof operation === 'function'
          ? operation(tx)
          : Promise.all(operation),
    ),
  };
  const db = mock as unknown as PrismaService;
  const projects = new ProjectsService(db);
  const publication = new ProjectPublicationService(db);
  const slug = new ProjectSlugService(db, {
    get: () => 'http://localhost:3000',
  } as unknown as ConfigService);
  const lifecycle = new ProjectLifecycleService(db);
  return { mock, projects, publication, slug, lifecycle };
}
type Fixture = ReturnType<typeof setup>;
type Operation = (fixture: Fixture, user: string) => Promise<unknown>;
const ownedActions: Array<[string, Operation]> = [
  ['detail', (f, u) => f.projects.findOne(u, id)],
  ['update', (f, u) => f.projects.update(u, id, validUpdate)],
  ['delete', (f, u) => f.projects.remove(u, id)],
  ['publish', (f, u) => f.publication.publish(u, id)],
  ['unpublish', (f, u) => f.publication.unpublish(u, id)],
  ['slug check', (f, u) => f.slug.checkAvailability(u, id, 'minh-va-linh')],
  ['slug update', (f, u) => f.slug.updateSlug(u, id, 'minh-va-linh')],
  ['public URL', (f, u) => f.slug.getPublicUrl(u, id)],
  ['lifecycle', (f, u) => f.lifecycle.getLifecycle(u, id)],
  ['renew', (f, u) => f.lifecycle.renew(u, id)],
];
const authenticatedActions: Array<[string, Operation]> = [
  ...ownedActions,
  ['create', (f, u) => f.projects.create(u, validCreate)],
  ['list', (f, u) => f.projects.findAllMine(u, validQuery)],
];

function draft() {
  return {
    id,
    themeId: 'theme-1',
    themeVersionId: 'version-1',
    name: 'Thiệp cưới',
    status: ProjectStatus.DRAFT,
    slug: null,
    publishedAt: null,
    expiresAt: null,
    data: {},
    updatedAt: new Date(),
    themeVersion: { id: 'version-1', themeId: 'theme-1', isPublished: true },
    _count: { guests: 0, orderItems: 0 },
  };
}

describe('Projects module security contracts — mocked database', () => {
  let f: Fixture;
  beforeEach(() => {
    f = setup();
    f.mock.project.findFirst.mockResolvedValue(null);
  });

  it.each(authenticatedActions)(
    'rejects missing identity for %s before querying',
    async (_name, operation) => {
      for (const bad of [undefined, null, '', '   ']) {
        await expect(
          operation(f, bad as unknown as string),
        ).rejects.toBeInstanceOf(UnauthorizedException);
      }
      expect(f.mock.$transaction).not.toHaveBeenCalled();
      expect(f.mock.project.findFirst).not.toHaveBeenCalled();
      expect(f.mock.project.findMany).not.toHaveBeenCalled();
      expect(f.mock.theme.findFirst).not.toHaveBeenCalled();
    },
  );

  it.each(ownedActions)(
    'uses owner-scoped lookup and no write for unauthorized %s',
    async (_name, operation) => {
      await expect(operation(f, other)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(f.mock.project.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id, userId: other },
        }),
      );
      expect(f.mock.project.updateMany).not.toHaveBeenCalled();
      expect(f.mock.project.deleteMany).not.toHaveBeenCalled();
      expect(f.mock.project.findUnique).not.toHaveBeenCalled();
    },
  );

  it.each([
    { userId: other },
    { status: 'PUBLISHED' },
    { themeVersionId: 'other-version' },
    { slug: 'custom-link' },
    { expiresAt: '2099-01-01T00:00:00Z' },
    { publishedAt: '2026-01-01T00:00:00Z' },
    { price: 0 },
    { role: 'ADMIN' },
    { id: 'custom-id' },
  ])(
    'rejects forbidden create/update fields even without a ValidationPipe %#',
    async (extra) => {
      await expect(
        f.projects.create(owner, {
          ...validCreate,
          ...extra,
        } as CreateProjectDto),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        f.projects.update(owner, id, {
          ...validUpdate,
          ...extra,
        } as UpdateProjectDto),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(f.mock.$transaction).not.toHaveBeenCalled();
      expect(f.mock.project.create).not.toHaveBeenCalled();
      expect(f.mock.project.updateMany).not.toHaveBeenCalled();
    },
  );

  it('cannot switch pinned theme or version on an existing project', async () => {
    await expect(
      f.projects.update(owner, id, {
        ...validUpdate,
        themeId: 'other-theme',
      } as UpdateProjectDto),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(f.mock.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    { page: 0 },
    { page: 100001 },
    { page: 1.5 },
    { page: Infinity },
    { limit: 0 },
    { limit: 101 },
    { limit: -1 },
    { search: 'a'.repeat(151) },
    { status: 'ADMIN' },
    { userId: other },
  ])(
    'bounds resource usage and rejects arbitrary owner filter %#',
    async (extra) => {
      await expect(
        f.projects.findAllMine(owner, {
          ...validQuery,
          ...extra,
        } as QueryProjectsDto),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(f.mock.project.findMany).not.toHaveBeenCalled();
      expect(f.mock.project.count).not.toHaveBeenCalled();
    },
  );

  it('keeps owner scope, keyword OR and expiration filter AND together', async () => {
    f.mock.project.findMany.mockResolvedValue([]);
    f.mock.project.count.mockResolvedValue(0);
    await f.projects.findAllMine(owner, {
      ...validQuery,
      status: ProjectStatus.EXPIRED,
      search: 'minh',
    });
    const where = {
      userId: owner,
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
      OR: [
        { name: { contains: 'minh', mode: 'insensitive' } },
        { slug: { contains: 'minh', mode: 'insensitive' } },
      ],
    };
    expect(f.mock.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where }),
    );
    expect(f.mock.project.count).toHaveBeenCalledWith({ where });
    const select = f.mock.project.findMany.mock.calls[0][0].select;
    expect(select).not.toHaveProperty('data');
    expect(select).not.toHaveProperty('user');
    expect(select).not.toHaveProperty('guests');
    expect(select).not.toHaveProperty('orderItems');
    expect(select.themeVersion.select).not.toHaveProperty('schema');
  });

  it('rejects inconsistent pinned version instead of returning the wrong theme data', async () => {
    f.mock.project.findFirst.mockResolvedValue({
      ...draft(),
      themeVersion: { ...draft().themeVersion, id: 'other-version' },
    });
    await expect(f.projects.findOne(owner, id)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it.each(['P2003', 'P2034'])(
    'returns a controlled client error when DB rejects draft deletion (%s)',
    async (code) => {
      f.mock.project.findFirst.mockResolvedValue(draft());
      f.mock.project.deleteMany.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('test conflict', {
          code,
          clientVersion: '6.19.3',
        }),
      );
      const result = f.projects.remove(owner, id);
      await expect(result).rejects.toBeInstanceOf(HttpException);
      const error = await result.catch((e: HttpException) => e);
      expect(error).toBeInstanceOf(HttpException);
      expect(code === 'P2034' ? [409] : [400, 409]).toContain(
        (error as HttpException).getStatus(),
      );
    },
  );
});
