import {
  BadRequestException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import sharp from 'sharp';
import { MediaStatus } from '@prisma/client';
import type { PrismaService } from '../../../database/prisma.service';
import type {
  StorageProvider,
  StorageUploadInput,
} from '../storage/storage-provider.interface';
import { MediaService } from './media.service';
import { ImageOptimizationService } from './image-optimization.service';
import { MediaQuotaService } from './media-quota.service';

let original: Buffer;
let file: Express.Multer.File;

beforeAll(async () => {
  original = await sharp({
    create: { width: 16, height: 12, channels: 3, background: '#ffccaa' },
  })
    .png()
    .toBuffer();
  file = {
    buffer: original,
    size: original.length,
    mimetype: 'image/png',
    originalname: 'photo.png',
  } as Express.Multer.File;
});

describe('MediaService optimized upload', () => {
  let calls: string[];
  let failAt: string | undefined;
  let created: Record<string, unknown>;
  let uploaded: StorageUploadInput | undefined;
  const mockDb = {
    $queryRaw: async () => [{ id: 'user-1' }],
    mediaAsset: {
      aggregate: async () => ({
        _sum: { sizeBytes: failAt === 'quota' ? 100n * 1024n * 1024n : 0n },
        _count: { _all: 0 },
      }),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        calls.push('create');
        if (failAt === 'create') throw new Error('DB unavailable');
        created = data;
        return { id: 'asset-1' };
      },
      update: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        calls.push('finalize');
        if (failAt === 'finalize') throw new Error('unknown commit');
        expect(where).toEqual({ id: 'asset-1', status: MediaStatus.PENDING });
        expect(data).toEqual({ status: MediaStatus.READY });
        // Mock the allow-listed database select.
        return {
          id: 'asset-1',
          fileName: created.fileName,
          originalName: created.originalName,
          mimeType: created.mimeType,
          sizeBytes: created.sizeBytes,
          originalSizeBytes: created.originalSizeBytes,
          width: created.width,
          height: created.height,
          type: created.type,
          status: data.status,
          createdAt: new Date(1),
        };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        calls.push('failed');
        expect(where).toEqual({ id: 'asset-1', status: MediaStatus.PENDING });
        expect(data).toEqual({ status: MediaStatus.FAILED });
        return { count: 1 };
      },
    },
  };
  const prisma = {
    ...mockDb,
    $transaction: async (work: (tx: typeof mockDb) => Promise<unknown>) =>
      work(mockDb),
  } as unknown as PrismaService;
  const storage = {
    upload: async (input: StorageUploadInput) => {
      calls.push('upload');
      uploaded = input;
      if (failAt === 'upload') throw new Error('timeout');
    },
    delete: async () => {
      calls.push('delete');
    },
  } as unknown as StorageProvider;
  const service = new MediaService(
    prisma,
    storage,
    new ImageOptimizationService(),
    new MediaQuotaService(prisma),
  );

  beforeEach(() => {
    calls = [];
    failAt = undefined;
    created = {};
    uploaded = undefined;
  });

  it('persists the optimized metadata and uploads ONLY WebP privately before READY', async () => {
    const result = await service.uploadImage('user-1', file);
    expect(calls).toEqual(['create', 'upload', 'finalize']);
    expect(created).toMatchObject({
      userId: 'user-1',
      status: 'PENDING',
      bucket: 'PRIVATE',
      publicUrl: null,
      mimeType: 'image/webp',
      originalName: 'photo.png',
      width: 16,
      height: 12,
      originalSizeBytes: BigInt(original.length),
    });
    expect(created.storageKey).toMatch(
      /^users\/user-1\/images\/[0-9a-f-]{36}\.webp$/,
    );
    expect(uploaded).toMatchObject({
      bucket: 'private',
      key: created.storageKey,
      contentType: 'image/webp',
    });
    if (!uploaded) throw new Error('Expected upload');
    expect(uploaded.body.equals(original)).toBe(false);
    expect(await sharp(uploaded.body).metadata()).toMatchObject({
      format: 'webp',
      width: 16,
      height: 12,
    });
    expect(created.sizeBytes).toBe(BigInt(uploaded.body.length));
    expect(result).toMatchObject({
      status: 'READY',
      mimeType: 'image/webp',
      originalSizeBytes: String(original.length),
      sizeBytes: String(uploaded.body.length),
      width: 16,
      height: 12,
    });
    expect(result).not.toHaveProperty('storageKey');
    expect(result).not.toHaveProperty('publicUrl');
    expect(() => JSON.stringify(result)).not.toThrow();
  });

  it('never uploads when quota is exhausted', async () => {
    failAt = 'quota';
    await expect(service.uploadImage('user-1', file)).rejects.toBeInstanceOf(
      PayloadTooLargeException,
    );
    expect(calls).toEqual([]);
  });

  it('never uploads when pending DB creation fails', async () => {
    failAt = 'create';
    await expect(service.uploadImage('user-1', file)).rejects.toThrow(
      'DB unavailable',
    );
    expect(calls).toEqual(['create']);
  });

  it('marks uncertain storage failures FAILED without blind deletion', async () => {
    failAt = 'upload';
    await expect(service.uploadImage('user-1', file)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(calls).toEqual(['create', 'upload', 'failed']);
  });

  it('retains durable record and bytes if final update is uncertain', async () => {
    failAt = 'finalize';
    await expect(service.uploadImage('user-1', file)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(calls).toEqual(['create', 'upload', 'finalize']);
  });

  it('rejects unauthorized and invalid images before database or storage', async () => {
    await expect(service.uploadImage('', file)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      service.uploadImage('user-1', undefined),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.uploadImage('user-1', {
        ...file,
        buffer: original.subarray(0, 8),
        size: 8,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(calls).toEqual([]);
  });
});
