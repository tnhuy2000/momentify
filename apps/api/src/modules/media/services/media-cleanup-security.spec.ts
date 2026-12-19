import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { MediaStatus, UserRole } from '@prisma/client';
import type { PrismaService } from '../../../database/prisma.service';
import type { StorageProvider } from '../storage/storage-provider.interface';
import type { MediaReferenceService } from './media-reference.service';
import { MediaCleanupService } from './media-cleanup.service';

describe('MediaCleanupService security regression', () => {
  const fileName = 'a24d8e42-7a2c-4ceb-9e5f-cdab60873b10.webp';
  const fixture = {
    id: 'asset-1',
    userId: 'owner-1',
    fileName,
    storageKey: 'users/owner-1/images/' + fileName,
    status: MediaStatus.FAILED,
    sizeBytes: 42n,
    updatedAt: new Date(0),
    cleanupStartedAt: null,
  };
  let role: UserRole;
  let active: boolean;
  let failHead: boolean;
  let calls: string[];
  let originalEnv: string | undefined;
  let originalFlag: string | undefined;
  const prisma = {
    user: {
      findFirst: async (args: unknown) => {
        calls.push('actor');
        expect(args).toMatchObject({
          where: { id: 'actor-1', status: 'ACTIVE' },
        });
        return active ? { role } : null;
      },
    },
    mediaAsset: {
      findMany: async (args: unknown) => {
        calls.push('list');
        expect(args).toMatchObject({
          skip: 0,
          take: 21,
          where: {
            bucket: 'PRIVATE',
            type: 'IMAGE',
            storageProvider: 's3',
            mimeType: 'image/webp',
            publicUrl: null,
            archivedAt: null,
            updatedAt: { lt: expect.any(Date) },
            OR: [
              { status: { in: ['PENDING', 'FAILED'] }, cleanupStartedAt: null },
              { status: 'DELETING', cleanupStartedAt: { not: null } },
            ],
          },
        });
        return Array.from({ length: 21 }, (_, i) => ({
          ...fixture,
          id: 'asset-' + i,
        }));
      },
      findFirst: async (args: unknown) => {
        calls.push('candidate');
        expect(args).toMatchObject({ where: { id: fixture.id } });
        return fixture;
      },
      deleteMany: async () => {
        throw new Error('Unexpected DB delete');
      },
    },
    $transaction: async () => {
      throw new Error('Unexpected write transaction');
    },
  } as unknown as PrismaService;
  const storage = {
    head: async (ref: unknown) => {
      calls.push('head');
      expect(ref).toEqual({ bucket: 'private', key: fixture.storageKey });
      if (failHead) throw new Error('SDK error with confidential details');
      return null;
    },
    delete: async () => {
      throw new Error('Unexpected object delete');
    },
  } as unknown as StorageProvider;
  const references = {} as MediaReferenceService;
  const service = new MediaCleanupService(prisma, storage, references);

  beforeEach(() => {
    role = UserRole.ADMIN;
    active = true;
    failHead = false;
    calls = [];
    originalEnv = process.env.NODE_ENV;
    originalFlag = process.env.MEDIA_CLEANUP_ALLOW_DELETE;
  });
  afterEach(() => {
    if (originalEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnv;
    if (originalFlag === undefined)
      delete process.env.MEDIA_CLEANUP_ALLOW_DELETE;
    else process.env.MEDIA_CLEANUP_ALLOW_DELETE = originalFlag;
  });

  it.each([
    UserRole.CUSTOMER,
    UserRole.CONTENT_MANAGER,
    UserRole.ORDER_MANAGER,
    UserRole.SUPPORT,
  ])(
    'denies role %s before accessing candidate rows or storage',
    async (deniedRole) => {
      role = deniedRole;
      await expect(service.listCandidates('actor-1')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      await expect(
        service.inspectAdmin('actor-1', fixture.id),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(calls).toEqual(['actor', 'actor']);
    },
  );

  it('rejects inactive administrators', async () => {
    active = false;
    await expect(service.listCandidates('actor-1')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(calls).toEqual(['actor']);
  });

  it('returns bounded, JSON-safe candidate metadata only', async () => {
    role = UserRole.SUPER_ADMIN;
    const result = await service.listCandidates('actor-1');
    expect(result).toMatchObject({ page: 1, hasNextPage: true });
    expect(result.items).toHaveLength(20);
    expect(result.items[0].sizeBytes).toBe('42');
    expect(result.items[0]).not.toHaveProperty('storageKey');
    expect(result.items[0]).not.toHaveProperty('fileName');
    expect(calls).toEqual(['actor', 'list']);
  });

  it('rejects invalid page size without querying candidates', async () => {
    await expect(
      service.listCandidates('actor-1', 10001),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(calls).toEqual(['actor']);
  });

  it('does not interpret missing or unverified HEAD as permission to delete', async () => {
    const result = await service.inspectAdmin('actor-1', fixture.id);
    expect(result).toMatchObject({
      observation: 'MISSING_OR_UNVERIFIED',
      objectSizeBytes: null,
      action: 'MANUAL_REVIEW',
    });
    expect(result).not.toHaveProperty('storageKey');
    expect(calls).toEqual(['actor', 'candidate', 'head']);
  });

  it('returns 503 for uncertain HEAD instead of exposing the SDK error', async () => {
    failHead = true;
    await expect(
      service.inspectAdmin('actor-1', fixture.id),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(calls).toEqual(['actor', 'candidate', 'head']);
  });

  it('blocks purge in production even if opt-in and confirmed', async () => {
    process.env.NODE_ENV = 'production';
    process.env.MEDIA_CLEANUP_ALLOW_DELETE = 'true';
    await expect(service.purgeOffline(fixture.id, true)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(calls).toEqual([]);
  });

  it('blocks purge when the opt-in is missing', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.MEDIA_CLEANUP_ALLOW_DELETE;
    await expect(service.purgeOffline(fixture.id, true)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(calls).toEqual([]);
  });
});
