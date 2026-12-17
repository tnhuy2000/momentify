import type { Prisma } from '@prisma/client';

/**
 * Internal persistence projection, NOT the public response.
 * Render schema/data will be handled separately in 3.9.3.
 */
export const publicInvitationSelect = {
  slug: true,
  status: true,
  publishedAt: true,
  expiresAt: true,
  themeId: true,
  themeVersionId: true,
  themeVersion: {
    select: {
      id: true,
      themeId: true,
      version: true,
      isPublished: true,
    },
  },
} satisfies Prisma.ProjectSelect;
