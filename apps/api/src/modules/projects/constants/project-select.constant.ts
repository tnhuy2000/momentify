import { Prisma } from '@prisma/client';

export const projectListSelect = {
  id: true,
  name: true,
  slug: true,
  status: true,

  themeId: true,
  themeVersionId: true,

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
      price: true,
    },
  },

  themeVersion: {
    select: {
      id: true,
      version: true,
    },
  },
} satisfies Prisma.ProjectSelect;

export const projectDetailSelect = {
  ...projectListSelect,

  userId: true,
  data: true,

  themeVersion: {
    select: {
      id: true,
      version: true,
      name: true,
      schema: true,
      styles: true,
    },
  },
} satisfies Prisma.ProjectSelect;
