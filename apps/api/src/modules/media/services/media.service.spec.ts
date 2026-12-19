import {
  BadRequestException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import sharp from 'sharp';
import { MediaStatus } from '@prisma/client';
import type { PrismaService } from '../../../database/prisma.service';
import type { StorageProvider } from '../storage/storage-provider.interface';
import { MediaService } from './media.service';

let buffer: Buffer;
let image: Express.Multer.File;

beforeAll(async () => {
  buffer = await sharp({
    create: { width: 16, height: 12, channels: 3, background: '#ffccaa' },
  })
    .png()
    .toBuffer();
  image = {
    buffer,
    size: buffer.length,
    mimetype: 'image/png',
    originalname: 'pic.png',
  } as Express.Multer.File;
});

describe('MediaService staged upload', () => {
  let calls: string[];
  let failAt: string | undefined;
  let createInput: { data: { storageKey: string } } | undefined;
  let createFailure: Error;
  const prisma = {
    mediaAsset: {
      create: async (input: unknown) => {
        calls.push('create');
        createInput = input as { data: { storageKey: string } };
        if (failAt === 'create') throw createFailure;
        return { id: 'asset-1' };
      },
      update: async () => {
        calls.push('finalize');
        if (failAt === 'finalize') throw new Error('unknown commit');
        return {
          id: 'asset-1',
          fileName: 'random.png',
          originalName: 'pic.png',
          mimeType: 'image/png',
          sizeBytes: BigInt(buffer.length),
          type: 'IMAGE',
          status: MediaStatus.UPLOADED,
          width: 16,
          height: 12,
          createdAt: new Date(1),
        };
      },
      updateMany: async () => {
        calls.push('failed');
        return { count: 1 };
      },
    },
  } as unknown as PrismaService;
  const storage = {
    upload: async () => {
      calls.push('upload');
      if (failAt === 'upload') throw new Error('timeout');
    },
    delete: async () => {
      calls.push('delete');
    },
  } as unknown as StorageProvider;
  const service = new MediaService(prisma, storage);

  beforeEach(() => {
    calls = [];
    failAt = undefined;
    createInput = undefined;
    createFailure = new Error('DB unavailable');
  });

  it('persists key before PUT and finalizes after PUT, serializes BigInt', async () => {
    const value = await service.uploadImage('user-1', image);
    expect(calls).toEqual(['create', 'upload', 'finalize']);
    expect(createInput?.data).toMatchObject({
      userId: 'user-1',
      status: 'PENDING',
      bucket: 'PRIVATE',
      publicUrl: null,
      width: 16,
      height: 12,
    });
    expect(createInput?.data.storageKey).toMatch(/^users\/user-1\/images\//);
    expect(value.status).toBe('UPLOADED');
    expect(value).toMatchObject({ width: 16, height: 12 });
    expect(value.sizeBytes).toBe(String(buffer.length));
    expect(value).not.toHaveProperty('storageKey');
    expect(value).not.toHaveProperty('publicUrl');
    expect(() => JSON.stringify(value)).not.toThrow();
  });
  it('does not touch storage if database create fails', async () => {
    failAt = 'create';
    await expect(service.uploadImage('user-1', image)).rejects.toBe(
      createFailure,
    );
    expect(calls).toEqual(['create']);
  });
  it('keeps a durable failed record on ambiguous upload error', async () => {
    failAt = 'upload';
    await expect(service.uploadImage('user-1', image)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(calls).toEqual(['create', 'upload', 'failed']);
  });
  it('does not delete bytes on ambiguous finalize failure', async () => {
    failAt = 'finalize';
    await expect(service.uploadImage('user-1', image)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(calls).toEqual(['create', 'upload', 'finalize']);
  });
  it('rejects invalid requests before database or storage', async () => {
    await expect(service.uploadImage('', image)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      service.uploadImage('user-1', undefined),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.uploadImage('user-1', {
        ...image,
        buffer: buffer.subarray(0, 8),
        size: 8,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(calls).toEqual([]);
  });
});
