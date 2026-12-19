import {
  PayloadTooLargeException,
  UnauthorizedException,
} from '@nestjs/common';
import type { PrismaService } from '../../../database/prisma.service';
import { MEDIA_USER_QUOTA_BYTES } from '../constants/media-quota.constants';
import { MediaQuotaService } from './media-quota.service';

const fileName = 'a24d8e42-7a2c-4ceb-9e5f-cdab60873b10.webp';
const input = {
  fileName,
  storageKey: 'users/user-1/images/' + fileName,
  originalName: 'photo.png',
  sizeBytes: 10n,
  originalSizeBytes: 100n,
  width: 20,
  height: 20,
};

describe('MediaQuotaService', () => {
  let used: bigint;
  let calls: string[];
  let active: boolean;
  let createData: Record<string, unknown>;
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray, ...params: unknown[]) => {
      calls.push('lock');
      expect(sql.join('?')).toContain('FOR UPDATE');
      expect(params).toEqual(['user-1']);
      return active ? [{ id: 'user-1' }] : [];
    },
    mediaAsset: {
      aggregate: async (query: { where: Record<string, unknown> }) => {
        calls.push('sum');
        expect(query.where).toEqual({ userId: 'user-1' }); // all states/archive
        return { _sum: { sizeBytes: used }, _count: { _all: 2 } };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        calls.push('reserve');
        createData = data;
        return { id: 'pending-1' };
      },
    },
  };
  const prisma = {
    ...tx,
    user: { findFirst: async () => (active ? { id: 'user-1' } : null) },
    $transaction: async (
      work: (db: typeof tx) => Promise<unknown>,
      options: { isolationLevel: string },
    ) => {
      expect(options.isolationLevel).toBe('ReadCommitted');
      return work(tx);
    },
  } as unknown as PrismaService;
  const quota = new MediaQuotaService(prisma);
  beforeEach(() => {
    used = 0n;
    calls = [];
    active = true;
    createData = {};
  });

  it('locks then sums then creates a PENDING reservation, accepting exact quota', async () => {
    used = MEDIA_USER_QUOTA_BYTES - input.sizeBytes;
    expect(await quota.reserveImage('user-1', input)).toEqual({
      id: 'pending-1',
    });
    expect(calls).toEqual(['lock', 'sum', 'reserve']);
    expect(createData).toMatchObject({
      status: 'PENDING',
      bucket: 'PRIVATE',
      userId: 'user-1',
      sizeBytes: 10n,
    });
  });

  it('rejects excess quota before creating any row', async () => {
    used = MEDIA_USER_QUOTA_BYTES - input.sizeBytes + 1n;
    await expect(quota.reserveImage('user-1', input)).rejects.toBeInstanceOf(
      PayloadTooLargeException,
    );
    expect(calls).toEqual(['lock', 'sum']);
  });

  it('returns string usage and clamps remaining when legacy usage exceeds limit', async () => {
    used = MEDIA_USER_QUOTA_BYTES + 1n;
    expect(await quota.getUsage('user-1')).toMatchObject({
      quotaBytes: String(MEDIA_USER_QUOTA_BYTES),
      usedBytes: String(used),
      remainingBytes: '0',
      assetCount: 2,
      maxProjectImages: 30,
    });
  });

  it('rejects inactive owner before aggregation', async () => {
    active = false;
    await expect(quota.reserveImage('user-1', input)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(calls).toEqual(['lock']);
  });
});
