import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MediaStatus } from '@prisma/client';
import type { PrismaService } from '../../../database/prisma.service';
import type {
  StorageObjectMetadata,
  StorageProvider,
} from '../storage/storage-provider.interface';
import type { MediaReferenceService } from './media-reference.service';
import { MediaCleanupService } from './media-cleanup.service';

const fileName = 'a24d8e42-7a2c-4ceb-9e5f-cdab60873b10.webp';
const fixture = {
  id: 'asset-1',
  userId: 'user-1',
  fileName,
  storageKey: 'users/user-1/images/' + fileName,
  status: MediaStatus.FAILED as MediaStatus,
  sizeBytes: 42n,
  updatedAt: new Date(0),
  cleanupStartedAt: null as Date | null,
};

describe('MediaCleanupService offline staged cleanup', () => {
  let row: typeof fixture | null;
  let object: StorageObjectMetadata | null;
  let used: boolean;
  let calls: string[];
  let failure: string;
  const oldEnv = process.env.NODE_ENV;
  const oldDelete = process.env.MEDIA_CLEANUP_ALLOW_DELETE;
  const mediaAsset = {
    findFirst: async ({ where }: { where: Record<string, unknown> }) => {
      // Assert eligibility predicates are actually present in both read and claim.
      const filters =
        (where.AND as Record<string, unknown>[] | undefined)?.[0] ?? where;
      expect(filters).toMatchObject({
        bucket: 'PRIVATE',
        type: 'IMAGE',
        storageProvider: 's3',
        mimeType: 'image/webp',
        publicUrl: null,
        archivedAt: null,
        OR: [
          { status: { in: ['PENDING', 'FAILED'] }, cleanupStartedAt: null },
          { status: 'DELETING', cleanupStartedAt: { not: null } },
        ],
      });
      expect(filters.updatedAt).toHaveProperty('lt');
      return row && row.status !== MediaStatus.READY ? { ...row } : null;
    },
    updateMany: async ({
      data,
    }: {
      data: { status: MediaStatus; cleanupStartedAt: Date };
    }) => {
      calls.push('claim');
      if (!row) return { count: 0 };
      row.status = data.status;
      row.cleanupStartedAt = data.cleanupStartedAt;
      return { count: 1 };
    },
    deleteMany: async () => {
      calls.push('release');
      row = null;
      return { count: 1 };
    },
  };
  const tx = { mediaAsset, $queryRaw: async () => [] };
  const prisma = {
    mediaAsset,
    $transaction: async (work: (db: typeof tx) => Promise<unknown>) => work(tx),
  } as unknown as PrismaService;
  const storage = {
    head: async () => {
      calls.push('head');
      if (failure === 'head') throw Error('timeout');
      return object;
    },
    delete: async () => {
      calls.push('delete');
      if (failure === 'delete') throw Error('timeout');
      object = null;
    },
  } as unknown as StorageProvider;
  const references = {
    hasKnownReference: async () => used,
  } as unknown as MediaReferenceService;
  const service = new MediaCleanupService(prisma, storage, references);

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.MEDIA_CLEANUP_ALLOW_DELETE = 'true';
    row = { ...fixture };
    object = { sizeBytes: 42, contentType: 'image/webp' };
    used = false;
    calls = [];
    failure = '';
  });
  afterEach(() => {
    if (oldEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = oldEnv;
    if (oldDelete === undefined) delete process.env.MEDIA_CLEANUP_ALLOW_DELETE;
    else process.env.MEDIA_CLEANUP_ALLOW_DELETE = oldDelete;
  });

  it('inspection only; no deletion or quota release', async () => {
    expect(await service.inspect('asset-1')).toMatchObject({
      observation: 'PRESENT_MATCH',
      action: 'MANUAL_REVIEW',
      sizeBytes: '42',
    });
    expect(calls).toEqual(['head']);
  });

  it('requires opt-in and confirmation and excludes READY', async () => {
    await expect(service.purgeOffline('asset-1', false)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    process.env.MEDIA_CLEANUP_ALLOW_DELETE = 'false';
    await expect(service.purgeOffline('asset-1', true)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    process.env.MEDIA_CLEANUP_ALLOW_DELETE = 'true';
    row!.status = MediaStatus.READY;
    await expect(service.purgeOffline('asset-1', true)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(calls).toEqual([]);
  });

  it('retains records on metadata mismatch or known reference', async () => {
    object = { sizeBytes: 43, contentType: 'image/webp' };
    await expect(service.purgeOffline('asset-1', true)).rejects.toBeInstanceOf(
      ConflictException,
    );
    object = { sizeBytes: 42, contentType: 'image/webp' };
    used = true;
    await expect(service.purgeOffline('asset-1', true)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(calls).toEqual(['head', 'head']);
    expect(row?.status).toBe('FAILED');
  });

  it('keeps DELETING quota charged if storage deletion is uncertain', async () => {
    failure = 'delete';
    await expect(service.purgeOffline('asset-1', true)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(row?.status).toBe('DELETING');
    expect(calls).toEqual(['head', 'claim', 'delete']);
  });

  it('claims, deletes, checks absence, then releases DB record', async () => {
    expect(await service.purgeOffline('asset-1', true)).toEqual({
      id: 'asset-1',
      releasedBytes: '42',
      deleted: true,
    });
    expect(calls).toEqual(['head', 'claim', 'delete', 'head', 'release']);
    expect(row).toBeNull();
  });
});
