import { Prisma } from '@prisma/client';

// ============================================================
// PUBLIC THEME LIST
// ============================================================

export const publicThemeListSelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  thumbnail: true,
  previewUrl: true,
  price: true,
  compareAtPrice: true,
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

// ============================================================
// PUBLIC THEME DETAIL
// ============================================================

export const publicThemeDetailSelect = {
  ...publicThemeListSelect,

  currentVersion: {
    select: {
      id: true,
      version: true,
      name: true,
      description: true,
      thumbnail: true,
    },
  },
} satisfies Prisma.ThemeSelect;

// ============================================================
// PUBLIC THEME PREVIEW
// ============================================================

export const publicThemePreviewSelect = {
  id: true,
  name: true,
  slug: true,
  thumbnail: true,
  price: true,

  currentVersion: {
    select: {
      id: true,
      version: true,
      schema: true,
      styles: true,
    },
  },
} satisfies Prisma.ThemeSelect;
