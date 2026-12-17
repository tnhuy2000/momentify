import {
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';

// Project links live under /i/. Reserve the app's words and the auto-slug namespace.
const reservedSlugs = new Set([
  'admin',
  'api',
  'auth',
  'login',
  'logout',
  'register',
  'signup',
  'signin',
  'dashboard',
  'settings',
  'account',
  'user',
  'users',
  'theme',
  'themes',
  'category',
  'categories',
  'project',
  'projects',
  'preview',
  'publish',
  'unpublish',
  'public',
  'private',
  'support',
  'help',
  'about',
  'contact',
  'inv',
  'invite',
  'invitation',
  'invitations',
  'qr',
  'me',
  'new',
  'edit',
  'null',
  'undefined',
  'www',
  'static',
  'assets',
  'health',
  'status',
]);

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Compatible with persisted slugs accepted by publication management (3.8.3).
// Existing/generated slugs need not satisfy the stricter custom-slug policy.
export function isStoredProjectSlug(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 2 &&
    value.length <= 150 &&
    !/[^a-z0-9-]/.test(value) &&
    slugPattern.test(value)
  );
}

export function normalizeProjectSlug(raw: unknown): string {
  // Reject URL/path syntax, control characters and excessive input.
  if (
    typeof raw !== 'string' ||
    raw.length > 150 ||
    /[\/\\?#%:\x00-\x1f\x7f]/.test(raw)
  ) {
    throw new BadRequestException('Đường dẫn không hợp lệ');
  }

  const slug = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (slug.length < 3 || slug.length > 80 || !slugPattern.test(slug)) {
    throw new BadRequestException('Slug sau chuẩn hóa phải có 3–80 ký tự');
  }

  if (reservedSlugs.has(slug) || slug.startsWith('inv-')) {
    throw new BadRequestException('Đường dẫn này được hệ thống dành riêng');
  }

  return slug;
}

export function buildProjectPublicUrl(
  rawOrigin: unknown,
  slug: unknown,
  nodeEnv?: string,
): string {
  if (!isStoredProjectSlug(slug)) {
    throw new InternalServerErrorException('Slug của thiệp không hợp lệ');
  }

  if (typeof rawOrigin !== 'string' || !rawOrigin.trim()) {
    throw new InternalServerErrorException(
      'Chưa cấu hình PUBLIC_INVITATION_ORIGIN',
    );
  }

  let origin: URL;
  try {
    const input = rawOrigin.trim();
    if (!/^https?:\/\//i.test(input) || /[\x00-\x20\x7f]/.test(input)) {
      throw new Error('Invalid origin syntax');
    }
    origin = new URL(input);
  } catch {
    throw new InternalServerErrorException(
      'PUBLIC_INVITATION_ORIGIN không hợp lệ',
    );
  }

  if (
    !['http:', 'https:'].includes(origin.protocol) ||
    (nodeEnv === 'production' && origin.protocol !== 'https:') ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash ||
    /[?#\\]/.test(rawOrigin)
  ) {
    throw new InternalServerErrorException(
      'PUBLIC_INVITATION_ORIGIN không hợp lệ',
    );
  }

  // Never build links from Host or X-Forwarded-Host supplied by the client.
  return new URL('/i/' + encodeURIComponent(slug), origin.origin).toString();
}
