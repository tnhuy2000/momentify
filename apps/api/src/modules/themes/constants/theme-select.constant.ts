import { Prisma } from '@prisma/client';

// ============================================================
// THEME SELECT
// ============================================================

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

// ============================================================
// THEME VERSION SELECT
// ============================================================

export const themeVersionListSelect = {
  id: true,
  themeId: true,
  version: true,
  name: true,
  description: true,
  thumbnail: true,
  isPublished: true,
  createdAt: true,

  _count: {
    select: {
      projects: true,
      currentFor: true,
    },
  },
} satisfies Prisma.ThemeVersionSelect;

export const themeVersionSelect = {
  ...themeVersionListSelect,

  schema: true,
  styles: true,
} satisfies Prisma.ThemeVersionSelect;
