import type { Prisma } from '@prisma/client';

/**
 * List response: only metadata. Do not load potentially large data/schema blobs.
 */
export const projectListSelect = {
  id: true,
  themeId: true,
  themeVersionId: true,
  name: true,
  slug: true,
  status: true,
  publishedAt: true,
  expiresAt: true,
  createdAt: true,
  updatedAt: true,
  theme: {
    select: {
      id: true,
      name: true,
      slug: true,
      thumbnail: true,
      status: true,
    },
  },
  themeVersion: {
    select: {
      id: true,
      version: true,
      name: true,
      thumbnail: true,
    },
  },
} satisfies Prisma.ProjectSelect;

/**
 * Owner-only detail: load the pinned version, never the theme's current version.
 */
export const projectDetailSelect = {
  ...projectListSelect,
  data: true,
  themeVersion: {
    select: {
      ...projectListSelect.themeVersion.select,
      themeId: true,
      isPublished: true,
      schema: true,
      styles: true,
    },
  },
} satisfies Prisma.ProjectSelect;

export type ProjectListItem = Prisma.ProjectGetPayload<{
  select: typeof projectListSelect;
}>;

export type ProjectDetail = Prisma.ProjectGetPayload<{
  select: typeof projectDetailSelect;
}>;
