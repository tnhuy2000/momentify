import { Prisma } from '@prisma/client';

export const themeListSelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  thumbnail: true,
  previewUrl: true,
  price: true,
  compareAtPrice: true,
  status: true,
  categoryId: true,
  currentVersionId: true,
  createdAt: true,
  updatedAt: true,

  category: {
    select: {
      id: true,
      name: true,
      slug: true,
    },
  },
} satisfies Prisma.ThemeSelect;

export const themeDetailSelect = {
  ...themeListSelect,

  currentVersion: {
    select: {
      id: true,
      version: true,
      name: true,
      thumbnail: true,
      isPublished: true,
      createdAt: true,
    },
  },
} satisfies Prisma.ThemeSelect;

export const themeAdminDetailSelect = {
  ...themeDetailSelect,

  deletedAt: true,

  _count: {
    select: {
      versions: true,
      projects: true,
    },
  },
} satisfies Prisma.ThemeSelect;

export const themeVersionSelect = {
  id: true,
  themeId: true,
  version: true,
  name: true,
  description: true,
  thumbnail: true,
  schema: true,
  styles: true,
  isPublished: true,
  createdAt: true,
} satisfies Prisma.ThemeVersionSelect;
