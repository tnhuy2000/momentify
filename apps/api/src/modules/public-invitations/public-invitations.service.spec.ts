import { NotFoundException } from '@nestjs/common';
import { ProjectStatus } from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import { PublicInvitationsService } from './public-invitations.service';
import { publicInvitationSelect } from './constants/public-invitation-select.constant';

const slug = 'minh-va-linh';

function live() {
  return {
    slug,
    status: ProjectStatus.PUBLISHED as ProjectStatus,
    publishedAt: new Date('2026-01-01T00:00:00Z') as Date | null,
    expiresAt: null as Date | null,
    themeId: 'theme-1',
    themeVersionId: 'version-1',
    themeVersion: {
      id: 'version-1',
      themeId: 'theme-1',
      isPublished: true,
      version: 1,
    },
  };
}

describe('PublicInvitationsService', () => {
  const prisma = { project: { findFirst: jest.fn() } };
  const service = new PublicInvitationsService(
    prisma as unknown as PrismaService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.project.findFirst.mockResolvedValue(live());
  });

  it('filters available invitations in DB and returns allowlisted public metadata only', async () => {
    prisma.project.findFirst.mockResolvedValue({
      ...live(),
      userId: 'private-user',
      name: 'private name',
      data: { privateNote: 'private' },
      guests: [],
      orderItems: [],
      themeVersion: { ...live().themeVersion, schema: { defaultData: {} } },
    });
    await expect(service.findBySlug(slug)).resolves.toEqual({
      slug,
      available: true,
      themeVersion: { version: 1 },
    });
    expect(prisma.project.findFirst).toHaveBeenCalledWith({
      where: {
        slug,
        status: ProjectStatus.PUBLISHED,
        publishedAt: { not: null },
        OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
        themeVersion: { is: { isPublished: true } },
      },
      select: publicInvitationSelect,
    });
    expect(publicInvitationSelect).not.toHaveProperty('userId');
    expect(publicInvitationSelect).not.toHaveProperty('data');
    expect(publicInvitationSelect).not.toHaveProperty('guests');
    expect(publicInvitationSelect).not.toHaveProperty('orderItems');
    expect(publicInvitationSelect.themeVersion.select).not.toHaveProperty(
      'schema',
    );
  });

  it.each(['inv-' + 'a'.repeat(32), 'ab', 'a'.repeat(150)])(
    'resolves exact stored auto/legacy slug %s',
    async (storedSlug) => {
      prisma.project.findFirst.mockResolvedValue({
        ...live(),
        slug: storedSlug,
      });
      await expect(service.findBySlug(storedSlug)).resolves.toMatchObject({
        slug: storedSlug,
      });
    },
  );

  it.each([
    '',
    'a',
    'a'.repeat(151),
    'MINH-VA-LINH',
    'bad/path',
    'bad%2Fpath',
    '../test',
    'bad\nslug',
    ' bad ',
  ])('rejects invalid slug without DB lookup %#', async (malformed) => {
    await expect(service.findBySlug(malformed)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.project.findFirst).not.toHaveBeenCalled();
  });

  it('returns the same 404 for a missing invitation', async () => {
    prisma.project.findFirst.mockResolvedValue(null);
    await expect(service.findBySlug(slug)).rejects.toMatchObject({
      message: 'Thiệp không tồn tại hoặc không khả dụng',
    });
  });

  it.each([
    ProjectStatus.DRAFT,
    ProjectStatus.UNPUBLISHED,
    ProjectStatus.EXPIRED,
  ])(
    'rejects unavailable status %s even if a mock returns it',
    async (status) => {
      prisma.project.findFirst.mockResolvedValue({ ...live(), status });
      await expect(service.findBySlug(slug)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    },
  );

  it('rejects already elapsed expiry even when row status is PUBLISHED', async () => {
    prisma.project.findFirst.mockResolvedValue({
      ...live(),
      expiresAt: new Date(0),
    });
    await expect(service.findBySlug(slug)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('rejects expiry exactly at the read boundary', async () => {
    prisma.project.findFirst.mockImplementationOnce(async () => ({
      ...live(),
      expiresAt: new Date(),
    }));
    await expect(service.findBySlug(slug)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('accepts future expiry and grandfathered null expiry', async () => {
    prisma.project.findFirst.mockResolvedValueOnce({
      ...live(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    await expect(service.findBySlug(slug)).resolves.toMatchObject({
      available: true,
    });
    prisma.project.findFirst.mockResolvedValueOnce(live());
    await expect(service.findBySlug(slug)).resolves.toMatchObject({
      available: true,
    });
  });

  it.each([
    { slug: 'other-slug' },
    { publishedAt: null },
    { themeVersion: null },
    { themeVersion: { ...live().themeVersion, id: 'wrong-version' } },
    { themeVersion: { ...live().themeVersion, themeId: 'other-theme' } },
    { themeVersion: { ...live().themeVersion, isPublished: false } },
  ])('rejects inconsistent publication %#', async (override) => {
    prisma.project.findFirst.mockResolvedValue({ ...live(), ...override });
    await expect(service.findBySlug(slug)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('does not turn DB outages into a misleading 404', async () => {
    const error = new Error('database unavailable');
    prisma.project.findFirst.mockRejectedValueOnce(error);
    await expect(service.findBySlug(slug)).rejects.toBe(error);
  });
});
