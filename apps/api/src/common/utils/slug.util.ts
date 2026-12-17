import { RESERVED_SLUGS } from '../constants/reserved-slugs.constant';

export const SLUG_PATTERN =
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function generateSlug(
  value: string,
): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 150)
    .replace(/-+$/g, '');
}

export function isReservedSlug(
  slug: string,
): boolean {
  return RESERVED_SLUGS.has(
    slug.trim().toLowerCase(),
  );
}

export function isValidSlug(
  slug: unknown,
): slug is string {
  return (
    typeof slug === 'string' &&
    slug.length >= 2 &&
    slug.length <= 150 &&
    SLUG_PATTERN.test(slug) &&
    !isReservedSlug(slug)
  );
}
