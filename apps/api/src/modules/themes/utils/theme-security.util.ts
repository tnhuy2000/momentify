import {
  ALLOWED_MEDIA_PROTOCOLS,
  ALLOWED_THEME_SECTION_TYPES,
  ALLOWED_THEME_FONTS,
  THEME_SECURITY_LIMITS,
  HEX_COLOR_PATTERN,
} from '../constants/theme-security.constant';

// ============================================================
// SAFE MEDIA URL
// ============================================================

export function isSafeMediaUrl(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > THEME_SECURITY_LIMITS.MAX_URL_LENGTH
  ) {
    return false;
  }

  if (value !== value.trim() || /[\u0000-\u0020\u007f\\]/.test(value)) {
    return false;
  }

  if (!/^https:\/\//i.test(value)) {
    return false;
  }

  try {
    const url = new URL(value);

    if (!ALLOWED_MEDIA_PROTOCOLS.has(url.protocol)) {
      return false;
    }

    if (url.username || url.password || !url.hostname) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export function getSafeMediaUrl(value: unknown, fallback = ''): string {
  if (isSafeMediaUrl(value)) {
    return value;
  }

  return isSafeMediaUrl(fallback) ? fallback : '';
}

// ============================================================
// SAFE SECTION TYPE
// ============================================================

export function isAllowedSectionType(value: unknown): value is string {
  return typeof value === 'string' && ALLOWED_THEME_SECTION_TYPES.has(value);
}

// ============================================================
// SAFE COLOR
// ============================================================

export function isSafeColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_PATTERN.test(value);
}

export function getSafeColor(value: unknown, fallback = '#333333'): string {
  if (isSafeColor(value)) {
    return value;
  }

  return isSafeColor(fallback) ? fallback : '#333333';
}

// ============================================================
// SAFE FONT
// ============================================================

export function isAllowedFont(value: unknown): value is string {
  return typeof value === 'string' && ALLOWED_THEME_FONTS.has(value);
}

export function getSafeFont(value: unknown, fallback = 'Inter'): string {
  if (isAllowedFont(value)) {
    return value;
  }

  return isAllowedFont(fallback) ? fallback : 'Inter';
}

// ============================================================
// SAFE BORDER RADIUS
// ============================================================

export function getSafeBorderRadius(value: unknown, fallback = 0): number {
  const candidate =
    typeof value === 'number' && Number.isFinite(value)
      ? value
      : Number.isFinite(fallback)
        ? fallback
        : 0;

  return Math.min(
    THEME_SECURITY_LIMITS.MAX_BORDER_RADIUS,
    Math.max(0, candidate),
  );
}

// ============================================================
// SAFE FONT SIZE
// ============================================================

export function getSafeFontSize(value: unknown, fallback = 16): number {
  const candidate =
    typeof value === 'number' && Number.isFinite(value)
      ? value
      : Number.isFinite(fallback)
        ? fallback
        : 16;

  return Math.min(
    THEME_SECURITY_LIMITS.MAX_FONT_SIZE,
    Math.max(THEME_SECURITY_LIMITS.MIN_FONT_SIZE, candidate),
  );
}

// ============================================================
// PLAIN TEXT
// ============================================================

export function getPlainText(value: unknown, fallback = ''): string {
  const text = typeof value === 'string' ? value : fallback;

  return text.slice(0, THEME_SECURITY_LIMITS.MAX_TEXT_LENGTH);
}
