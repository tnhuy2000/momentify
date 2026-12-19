import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { PrismaService } from '../../../database/prisma.service';
import { mediaMetadataSelect } from '../constants/media-management.constants';
import { ProjectMediaService } from './project-media.service';

describe('ProjectMediaService list regression', () => {
  const asset = {
    id: 'asset-1',
    fileName: 'fixture.webp',
    originalName: 'fixture.png',
    mimeType: 'image/webp',
    sizeBytes: 42n,
    originalSizeBytes: 100n,
    type: 'IMAGE',
    status: 'READY',
    bucket: 'PRIVATE',
    width: 48,
    height: 32,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    archivedAt: null,
  };
  const owner = 'user-1';
  const projectId = 'project-1';
  const mediaFilter = {
    is: {
      userId: owner,
      status: 'READY',
      archivedAt: null,
      bucket: 'PRIVATE',
      type: 'IMAGE',
      storageProvider: 's3',
      mimeType: 'image/webp',
      publicUrl: null,
    },
  };
  let active: boolean;
  let owns: boolean;
  let links: Array<{ position: number; media: typeof asset }>;
  let calls: string[];
  let checkedLinks: boolean;

  function assertLinkQuery(query: unknown) {
    expect(query).toMatchObject({
      where: { media: mediaFilter },
      orderBy: { position: 'asc' },
      select: { position: true, media: { select: mediaMetadataSelect } },
    });
    checkedLinks = true;
  }

  // Supports both earlier implementations: nested Project.mediaLinks and
  // the direct ProjectMedia.findMany variant proposed for the TS2339 fix.
  // Both must enforce ownership and the same image eligibility predicates.
  const prisma = {
    user: {
      findFirst: async (args: unknown) => {
        calls.push('actor');
        expect(args).toMatchObject({ where: { id: owner, status: 'ACTIVE' } });
        return active ? { id: owner } : null;
      },
    },
    project: {
      findFirst: async (args: {
        where: unknown;
        select: { id: boolean; mediaLinks?: unknown };
      }) => {
        calls.push('project');
        expect(args.where).toEqual({ id: projectId, userId: owner });
        if (args.select.mediaLinks) assertLinkQuery(args.select.mediaLinks);
        return owns
          ? {
              id: projectId,
              ...(args.select.mediaLinks ? { mediaLinks: links } : {}),
            }
          : null;
      },
    },
    projectMedia: {
      findMany: async (args: unknown) => {
        calls.push('links');
        expect(owns).toBe(true);
        expect(args).toMatchObject({
          where: { projectId, project: { is: { userId: owner } } },
        });
        assertLinkQuery(args);
        return links;
      },
    },
  } as unknown as PrismaService;
  const service = new ProjectMediaService(prisma);

  beforeEach(() => {
    active = true;
    owns = true;
    links = [
      { position: 0, media: asset },
      {
        position: 2,
        media: { ...asset, id: 'asset-2', originalSizeBytes: 200n },
      },
    ];
    calls = [];
    checkedLinks = false;
  });

  it('returns ordered owner links and JSON-safe metadata without sensitive fields', async () => {
    const result = await service.list(owner, projectId);
    expect(checkedLinks).toBe(true);
    expect(JSON.parse(JSON.stringify(result))).toMatchObject({
      projectId,
      items: [
        {
          position: 0,
          media: { id: 'asset-1', sizeBytes: '42', originalSizeBytes: '100' },
        },
        { position: 2, media: { id: 'asset-2', originalSizeBytes: '200' } },
      ],
    });
    for (const item of result.items) {
      for (const key of [
        'storageKey',
        'storageProvider',
        'userId',
        'url',
        'publicUrl',
      ]) {
        expect(item.media).not.toHaveProperty(key);
        expect(mediaMetadataSelect).not.toHaveProperty(key);
      }
    }
  });

  it('returns an empty array for an owned project with no visible links', async () => {
    links = [];
    await expect(service.list(owner, projectId)).resolves.toEqual({
      projectId,
      items: [],
    });
    expect(checkedLinks).toBe(true);
  });

  it('returns 404 for a foreign or missing project, never listing its links', async () => {
    owns = false;
    await expect(service.list(owner, projectId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(calls).toEqual(['actor', 'project']);
  });

  it('rejects an inactive user before project lookup', async () => {
    active = false;
    await expect(service.list(owner, projectId)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(calls).toEqual(['actor']);
  });

  it('rejects invalid project IDs without DB access', async () => {
    await expect(service.list(owner, '../other')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(calls).toEqual([]);
  });
});
