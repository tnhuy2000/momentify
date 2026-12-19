import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ProjectStatus } from '@prisma/client';
import type { PrismaService } from '../../../database/prisma.service';
import { ProjectMediaService } from './project-media.service';

const fileName = 'a24d8e42-7a2c-4ceb-9e5f-cdab60873b10.webp';
const asset = {
  id: 'media-1',
  userId: 'user-1',
  fileName,
  storageKey: 'users/user-1/images/' + fileName,
  archivedAt: null,
};

describe('ProjectMediaService', () => {
  let owned: boolean;
  let assets: (typeof asset)[];
  let status: ProjectStatus;
  let expiresAt: Date | null;
  let calls: string[];
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray) =>
      sql.join('').includes('"users"')
        ? [{ id: 'user-1' }]
        : owned
          ? [{ id: 'project-1' }]
          : [],
    project: { findFirst: async () => (owned ? { status, expiresAt } : null) },
    mediaAsset: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        expect(where).toMatchObject({
          userId: 'user-1',
          archivedAt: null,
          status: 'READY',
          bucket: 'PRIVATE',
        });
        return assets;
      },
    },
    projectMedia: {
      deleteMany: async () => {
        calls.push('detach');
      },
      createMany: async ({ data }: { data: unknown }) => {
        calls.push('attach');
        expect(data).toEqual([
          { projectId: 'project-1', mediaId: 'media-1', position: 0 },
        ]);
      },
    },
  };
  const prisma = {
    $transaction: async (work: (db: typeof tx) => Promise<unknown>) => work(tx),
  } as unknown as PrismaService;
  const service = new ProjectMediaService(prisma);
  beforeEach(() => {
    owned = true;
    assets = [asset];
    status = ProjectStatus.DRAFT;
    expiresAt = null;
    calls = [];
  });

  it('atomically replaces owner links', async () => {
    expect(await service.replace('user-1', 'project-1', ['media-1'])).toEqual({
      projectId: 'project-1',
      mediaIds: ['media-1'],
      count: 1,
    });
    expect(calls).toEqual(['detach', 'attach']);
  });

  it('rejects duplicates and over 30 before DB changes', async () => {
    await expect(
      service.replace('user-1', 'project-1', ['media-1', 'media-1']),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.replace(
        'user-1',
        'project-1',
        Array.from({ length: 31 }, (_, i) => 'id-' + i),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(calls).toEqual([]);
  });

  it('rejects foreign project, missing/foreign/archived assets and published/expired projects', async () => {
    owned = false;
    await expect(
      service.replace('user-1', 'project-1', ['media-1']),
    ).rejects.toBeInstanceOf(NotFoundException);
    owned = true;
    assets = [];
    await expect(
      service.replace('user-1', 'project-1', ['media-1']),
    ).rejects.toBeInstanceOf(NotFoundException);
    status = ProjectStatus.PUBLISHED;
    await expect(
      service.replace('user-1', 'project-1', ['media-1']),
    ).rejects.toBeInstanceOf(ConflictException);
    status = ProjectStatus.UNPUBLISHED;
    expiresAt = new Date(0);
    await expect(
      service.replace('user-1', 'project-1', ['media-1']),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(calls).toEqual([]);
  });

  it('detaches all on empty list', async () => {
    assets = [];
    expect(await service.replace('user-1', 'project-1', [])).toMatchObject({
      count: 0,
    });
    expect(calls).toEqual(['detach']);
  });
});
