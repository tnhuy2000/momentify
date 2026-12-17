import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { ProjectStatus } from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import { InvitationMetadataService } from './invitation-metadata.service';
import { PublicInvitationsService } from './public-invitations.service';

const slug = 'minh-va-linh';
const live = () => ({
  slug,
  status: ProjectStatus.PUBLISHED as ProjectStatus,
  publishedAt: new Date(1) as Date | null,
  expiresAt: new Date(Date.now() + 600_000) as Date | null,
  themeId: 'theme-1',
  themeVersionId: 'version-1',
  userId: 'secret-user-id',
  data: {
    groomName: 'Minh',
    brideName: 'Linh',
    photos: ['https://cdn.example/hidden.jpg'],
    message: 'secret-hidden-message',
    privateNote: 'secret-private-note',
  },
  themeVersion: {
    id: 'version-1',
    themeId: 'theme-1',
    version: 1,
    isPublished: true,
    schema: {
      schemaVersion: 1,
      sections: [
        { id: 'hero', type: 'wedding-hero' },
        { id: 'gallery', type: 'gallery', hidden: true },
        { id: 'message', type: 'message', enabled: false },
      ],
      defaultData: { privateNote: 'secret-default' },
    },
    styles: null,
  },
});

describe('Public invitation freshness and exposure regression', () => {
  let row: ReturnType<typeof live> | null;
  let failure: Error | undefined;
  let lookups: number;
  const prisma = {
    project: {
      // Deliberately return even unavailable rows, to exercise the service's
      // defensive check as well as the normal fresh lookup.
      findFirst: async () => {
        lookups += 1;
        if (failure) throw failure;
        return row;
      },
    },
  } as unknown as PrismaService;
  const config = {
    get: (key: string) =>
      (
        ({
          PUBLIC_INVITATION_ORIGIN: 'https://momentify.example',
          PUBLIC_INVITATION_SOCIAL_PREVIEW_MODE: 'personalized',
          PUBLIC_INVITATION_OG_IMAGE_ORIGINS: 'https://cdn.example',
          NODE_ENV: 'production',
        }) as Record<string, string>
      )[key],
  } as unknown as ConfigService;
  const service = new PublicInvitationsService(prisma);
  const metadata = new InvitationMetadataService(service, config);

  const read = {
    availability: (value = slug) => service.findBySlug(value),
    render: (value = slug) => service.getRenderBySlug(value),
    metadata: (value = slug) => metadata.getBySlug(value),
  };

  beforeEach(() => {
    row = live();
    failure = undefined;
    lookups = 0;
  });

  const readers = ['availability', 'render', 'metadata'] as const;
  for (const kind of readers) {
    describe(kind, () => {
      it('does not cache a successful response after unpublish', async () => {
        await expect(read[kind]()).resolves.toBeDefined();
        row = { ...live(), status: ProjectStatus.UNPUBLISHED };
        await expect(read[kind]()).rejects.toBeInstanceOf(NotFoundException);
        expect(lookups).toBe(2);
      });

      it('checks elapsed expiry even before lifecycle job updates status', async () => {
        await expect(read[kind]()).resolves.toBeDefined();
        row = { ...live(), expiresAt: new Date(0) };
        await expect(read[kind]()).rejects.toBeInstanceOf(NotFoundException);
        expect(lookups).toBe(2);
      });

      it('does not keep serving a deleted row', async () => {
        await expect(read[kind]()).resolves.toBeDefined();
        row = null;
        await expect(read[kind]()).rejects.toBeInstanceOf(NotFoundException);
        expect(lookups).toBe(2);
      });

      it('does not cache a missing result after publish', async () => {
        row = null;
        await expect(read[kind]()).rejects.toBeInstanceOf(NotFoundException);
        row = live();
        await expect(read[kind]()).resolves.toBeDefined();
        expect(lookups).toBe(2);
      });

      it('does not serve stale data during DB outages', async () => {
        await expect(read[kind]()).resolves.toBeDefined();
        failure = new Error('database unavailable');
        await expect(read[kind]()).rejects.toBe(failure);
        expect(lookups).toBe(2);
      });

      it('rejects malformed slug without reading the database', async () => {
        await expect(read[kind]('bad/path')).rejects.toBeInstanceOf(
          NotFoundException,
        );
        expect(lookups).toBe(0);
      });

      it('rejects an old slug after rename', async () => {
        await expect(read[kind]()).resolves.toBeDefined();
        row = { ...live(), slug: 'minh-linh-new' };
        await expect(read[kind]()).rejects.toBeInstanceOf(NotFoundException);
        await expect(read[kind]('minh-linh-new')).resolves.toBeDefined();
        expect(lookups).toBe(3);
      });
    });
  }

  it('returns new project content without an invalidation job', async () => {
    const before = await service.getRenderBySlug(slug);
    expect(before.data.brideName).toBe('Linh');
    expect((await metadata.getBySlug(slug)).title).toBe(
      'Minh & Linh – Thiệp cưới',
    );

    const changed = live();
    changed.data.brideName = 'An';
    row = changed;

    expect((await service.getRenderBySlug(slug)).data.brideName).toBe('An');
    expect((await metadata.getBySlug(slug)).title).toBe(
      'Minh & An – Thiệp cưới',
    );
    expect(lookups).toBe(4);
  });

  it('does not expose hidden section data or internal fields', async () => {
    expect(await service.findBySlug(slug)).toEqual({
      slug,
      available: true,
      themeVersion: { version: 1 },
    });
    const result = await service.getRenderBySlug(slug);
    expect(result.schema.sections).toEqual([
      { id: 'hero', type: 'wedding-hero' },
    ]);
    expect(result.data).toEqual({ groomName: 'Minh', brideName: 'Linh' });
    const seo = await metadata.getBySlug(slug);
    expect(seo.openGraph.images).toEqual([]);
    expect(JSON.stringify([result, seo])).not.toMatch(
      /secret-|hidden\.jpg|userId|themeVersionId|defaultData/,
    );
  });

  it('fails closed for unsafe stored render URLs without reusing old results', async () => {
    await expect(service.getRenderBySlug(slug)).resolves.toBeDefined();
    const invalid = live();
    row = {
      ...invalid,
      data: { ...invalid.data, groomName: 'javascript:alert(1)' },
    };
    await expect(service.getRenderBySlug(slug)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(metadata.getBySlug(slug)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
