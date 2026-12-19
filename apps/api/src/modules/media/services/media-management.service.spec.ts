import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { MediaStatus, UserRole } from '@prisma/client';
import type { PrismaService } from '../../../database/prisma.service';
import { MediaLibraryState } from '../dto/query-media.dto';
import type { QueryAdminMediaDto, QueryMediaDto } from '../dto/query-media.dto';
import type { StorageProvider } from '../storage/storage-provider.interface';
import { MediaManagementService } from './media-management.service';
import type { MediaReferenceService } from './media-reference.service';

const fileName = 'a24d8e42-7a2c-4ceb-9e5f-cdab60873b10.webp';
const owner = 'owner-1';
const baseAsset = {
  id: 'asset-1',
  userId: owner,
  fileName,
  originalName: 'photo.jpg',
  storageKey: 'users/' + owner + '/images/' + fileName,
  bucket: 'PRIVATE',
  status: MediaStatus.READY as MediaStatus,
  type: 'IMAGE',
  mimeType: 'image/webp',
  storageProvider: 's3',
  publicUrl: null,
  archivedAt: null as Date | null,
  sizeBytes: 40n,
  originalSizeBytes: 100n,
  width: 32,
  height: 24,
  createdAt: new Date(1),
  updatedAt: new Date(1),
};
type Where = Record<string, unknown>;
type Query = {
  where: Where;
  select?: Record<string, boolean>;
  data?: { archivedAt?: Date | null };
  skip?: number;
  take?: number;
};
const empty = {} as QueryMediaDto;

describe('MediaManagementService ownership', () => {
  let asset: typeof baseAsset;
  let roles: Record<string, UserRole>;
  let calls: Array<{ kind: string; query?: Query }>;
  let signed: Array<{ key: string; ttl: number }>;
  let inUse: boolean;
  let failure: string;
  let scanCount: number;
  const matches = (where: Where) =>
    Object.entries(where).every(([key, value]) => {
      if (key === 'OR') return true; // search shape separately asserted; mock not SQL
      const current = asset[key as keyof typeof asset];
      if (value && typeof value === 'object' && 'not' in value)
        return current !== value.not;
      return value === current;
    });
  const project = (select?: Record<string, boolean>) =>
    Object.fromEntries(
      Object.entries(asset).filter(([key]) => select?.[key] === true),
    );
  const mediaAsset = {
    findMany: async (query: Query) => {
      calls.push({ kind: 'list', query });
      return matches(query.where) ? [project(query.select)] : [];
    },
    count: async (query: Query) => {
      calls.push({ kind: 'count', query });
      return matches(query.where) ? 1 : 0;
    },
    findFirst: async (query: Query) => {
      calls.push({ kind: 'detail', query });
      return matches(query.where) ? project(query.select) : null;
    },
    findUnique: async (query: Query) => {
      calls.push({ kind: 'admin-detail', query });
      return matches(query.where) ? project(query.select) : null;
    },
    updateMany: async (query: Query) => {
      calls.push({ kind: 'update', query });
      if (failure === 'race' || !matches(query.where)) return { count: 0 };
      asset.archivedAt = query.data?.archivedAt ?? null;
      return { count: 1 };
    },
  };
  const tx = {
    mediaAsset,
    $queryRaw: async (sql: TemplateStringsArray, ...values: unknown[]) =>
      sql.join('').includes('FOR UPDATE')
        ? [{ id: values[0] }]
        : [{ set_config: '3000' }],
  };
  const prisma = {
    mediaAsset,
    user: {
      findFirst: async ({ where }: Query) => {
        expect(where.status).toBe('ACTIVE');
        const role = roles[String(where.id)];
        return role ? { role } : null;
      },
    },
    $transaction: async (work: unknown) => {
      if (Array.isArray(work)) return Promise.all(work);
      if (failure === 'serialization')
        throw Object.assign(new Error('conflict'), { code: 'P2034' });
      return (work as (client: typeof tx) => Promise<unknown>)(tx);
    },
  } as unknown as PrismaService;
  const storage = {
    getSignedReadUrl: async (key: string, ttl: number) => {
      signed.push({ key, ttl });
      if (failure === 'sign') throw Error('private SDK error');
      return 'https://example.invalid/temporary-test-url';
    },
    delete: async () => {
      calls.push({ kind: 'storage-delete' });
      throw new Error('Unsafe delete');
    },
  } as unknown as StorageProvider;
  const references = {
    hasKnownReference: async () => {
      scanCount++;
      if (failure === 'scan') throw Error('SQL error');
      return inUse;
    },
  } as unknown as MediaReferenceService;
  const service = new MediaManagementService(prisma, storage, references);

  beforeEach(() => {
    asset = { ...baseAsset };
    roles = {
      [owner]: UserRole.CUSTOMER,
      other: UserRole.CUSTOMER,
      admin: UserRole.ADMIN,
      super: UserRole.SUPER_ADMIN,
      support: UserRole.SUPPORT,
    };
    calls = [];
    signed = [];
    inUse = false;
    failure = '';
    scanCount = 0;
  });

  it('scopes the list/count to current owner and active optimized private rows', async () => {
    const result = await service.findAllMine(owner, empty);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      id: asset.id,
      sizeBytes: '40',
      originalSizeBytes: '100',
    });
    expect(result.items[0]).not.toHaveProperty('storageKey');
    expect(result.items[0]).not.toHaveProperty('userId');
    expect(calls[0].query?.where).toMatchObject({
      userId: owner,
      archivedAt: null,
      bucket: 'PRIVATE',
      status: 'READY',
      mimeType: 'image/webp',
    });
    expect(calls[0].query?.where).toEqual(calls[1].query?.where);
    expect(result.meta).toMatchObject({ page: 1, limit: 20, total: 1 });
    expect(() => JSON.stringify(result)).not.toThrow();
    expect((await service.findAllMine('other', empty)).items).toHaveLength(0);
  });

  it('rejects unsafe paging, unknown owner input and missing actor', async () => {
    await expect(
      service.findAllMine(owner, { limit: 1000 } as QueryMediaDto),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.findAllMine(owner, { userId: 'other' } as QueryAdminMediaDto),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.findAllMine('', empty)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(service.findAllMine('blocked', empty)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(calls).toHaveLength(0);
  });

  it('prevents cross-owner detail, preview, archive and restore even for an admin', async () => {
    for (const actor of ['other', 'admin']) {
      await expect(service.findOneMine(actor, asset.id)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(service.previewMine(actor, asset.id)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(service.archiveMine(actor, asset.id)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(service.restoreMine(actor, asset.id)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    }
    expect(signed).toHaveLength(0);
    expect(scanCount).toBe(0);
    expect(asset.archivedAt).toBeNull();
  });

  it('issues only a short-lived read URL for the verified storage key', async () => {
    const result = await service.previewMine(owner, asset.id);
    expect(result).toEqual({
      id: asset.id,
      url: 'https://example.invalid/temporary-test-url',
      expiresIn: 300,
    });
    expect(signed).toEqual([{ key: asset.storageKey, ttl: 300 }]);
    asset.storageKey = 'users/other/images/' + fileName;
    await expect(service.previewMine(owner, asset.id)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(signed).toHaveLength(1);
  });

  it('rejects legacy uploads and archived items; hides SDK error', async () => {
    asset.status = MediaStatus.UPLOADED;
    await expect(service.previewMine(owner, asset.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    asset.status = MediaStatus.READY;
    asset.archivedAt = new Date();
    await expect(service.previewMine(owner, asset.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    asset.archivedAt = null;
    failure = 'sign';
    await expect(service.previewMine(owner, asset.id)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('blocks known references and fails closed if scan fails', async () => {
    inUse = true;
    await expect(service.archiveMine(owner, asset.id)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(calls.some((c) => c.kind === 'update')).toBe(false);
    inUse = false;
    failure = 'scan';
    await expect(service.archiveMine(owner, asset.id)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(asset.archivedAt).toBeNull();
  });

  it('archives and restores without deleting R2, keeping READY', async () => {
    const result = await service.archiveMine(owner, asset.id);
    expect(result.archivedAt).toBeInstanceOf(Date);
    expect(asset.status).toBe('READY');
    expect((await service.findAllMine(owner, empty)).items).toHaveLength(0);
    expect(
      (
        await service.findAllMine(owner, {
          library: MediaLibraryState.ARCHIVED,
        } as QueryMediaDto)
      ).items,
    ).toHaveLength(1);
    await expect(service.findOneMine(owner, asset.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.previewMine(owner, asset.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await service.restoreMine(owner, asset.id);
    expect(asset.archivedAt).toBeNull();
    expect(calls.some((c) => c.kind === 'storage-delete')).toBe(false);
  });

  it('handles conditional write and serialization conflict', async () => {
    failure = 'race';
    await expect(service.archiveMine(owner, asset.id)).rejects.toBeInstanceOf(
      ConflictException,
    );
    failure = 'serialization';
    await expect(service.archiveMine(owner, asset.id)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('allows only active ADMIN/SUPER_ADMIN to view all metadata', async () => {
    for (const actor of [owner, 'support']) {
      await expect(service.findAllAdmin(actor, empty)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      await expect(
        service.findOneAdmin(actor, asset.id),
      ).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(calls).toHaveLength(0);
    asset.status = MediaStatus.FAILED;
    const result = await service.findAllAdmin('admin', {
      userId: owner,
      status: MediaStatus.FAILED,
    } as QueryAdminMediaDto);
    expect(result.items[0]).toMatchObject({ userId: owner, status: 'FAILED' });
    expect(result.items[0]).not.toHaveProperty('storageKey');
    expect(result.items[0]).not.toHaveProperty('publicUrl');
    expect(await service.findOneAdmin('super', asset.id)).toMatchObject({
      userId: owner,
    });
    expect(signed).toHaveLength(0);
  });
});
