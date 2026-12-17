import { NotFoundException } from '@nestjs/common';
import { ProjectStatus } from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import { PublicInvitationsService } from './public-invitations.service';
import { publicInvitationRenderSelect } from './constants/public-invitation-render-select.constant';

const slug = 'minh-va-linh';
const live = () => ({
  slug,
  status: ProjectStatus.PUBLISHED as ProjectStatus,
  publishedAt: new Date(1),
  expiresAt: null as Date | null,
  themeId: 'theme-1',
  themeVersionId: 'version-1',
  data: { groomName: 'Minh', brideName: 'Linh', privateNote: 'secret' },
  themeVersion: {
    id: 'version-1',
    themeId: 'theme-1',
    version: 1,
    isPublished: true,
    schema: {
      schemaVersion: 1,
      sections: [{ id: 'hero', type: 'wedding-hero' }],
      defaultData: { brideName: 'Demo' },
    },
    styles: null,
  },
});

describe('Public Invitations render API service', () => {
  const prisma = { project: { findFirst: jest.fn() } };
  const service = new PublicInvitationsService(
    prisma as unknown as PrismaService,
  );
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.project.findFirst.mockResolvedValue(live());
  });
  it('fetches pinned version and only returns public projection', async () => {
    await expect(service.getRenderBySlug(slug)).resolves.toEqual({
      slug,
      available: true,
      themeVersion: { version: 1 },
      schema: {
        schemaVersion: 1,
        sections: [{ id: 'hero', type: 'wedding-hero' }],
      },
      styles: {},
      data: { groomName: 'Minh', brideName: 'Linh' },
    });
    expect(prisma.project.findFirst).toHaveBeenCalledWith({
      where: {
        slug,
        status: ProjectStatus.PUBLISHED,
        publishedAt: { not: null },
        OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
        themeVersion: { is: { isPublished: true } },
      },
      select: publicInvitationRenderSelect,
    });
    expect(publicInvitationRenderSelect).not.toHaveProperty('userId');
    expect(publicInvitationRenderSelect).not.toHaveProperty('guests');
    expect(publicInvitationRenderSelect).not.toHaveProperty('orderItems');
  });
  it.each([
    ProjectStatus.DRAFT,
    ProjectStatus.UNPUBLISHED,
    ProjectStatus.EXPIRED,
  ])('rejects unavailable status %s', async (status) => {
    prisma.project.findFirst.mockResolvedValue({ ...live(), status });
    await expect(service.getRenderBySlug(slug)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
  it.each([
    null,
    { ...live(), expiresAt: new Date(0) },
    { ...live(), themeVersion: { ...live().themeVersion, themeId: 'wrong' } },
    {
      ...live(),
      themeVersion: { ...live().themeVersion, schema: { schemaVersion: 999 } },
    },
    { ...live(), data: { coverImage: 'javascript:alert(1)' } },
  ])(
    'hides missing/expired/inconsistent/invalid stored render data %#',
    async (row) => {
      prisma.project.findFirst.mockResolvedValue(row);
      await expect(service.getRenderBySlug(slug)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    },
  );
  it('rejects malformed lookup before the DB call', async () => {
    await expect(service.getRenderBySlug('bad/path')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.project.findFirst).not.toHaveBeenCalled();
  });
  it('does not mask an actual DB outage', async () => {
    const error = new Error('db unavailable');
    prisma.project.findFirst.mockRejectedValue(error);
    await expect(service.getRenderBySlug(slug)).rejects.toBe(error);
  });
});
