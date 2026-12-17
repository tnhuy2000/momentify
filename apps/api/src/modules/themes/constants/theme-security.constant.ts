export const ALLOWED_MEDIA_PROTOCOLS: ReadonlySet<string> = new Set(['https:']);

export const ALLOWED_THEME_SECTION_TYPES: ReadonlySet<string> = new Set([
  // Wedding
  'wedding-hero',
  'couple-intro',
  'love-story',

  // Birthday
  'birthday-hero',

  // Baby
  'baby-hero',

  // Longevity
  'longevity-hero',

  // Common
  'event-info',
  'countdown',
  'image-gallery',
  'location-map',
  'rsvp-form',
  'gift-info',
  'music-player',
  'thank-you',
]);

export const ALLOWED_THEME_FONTS: ReadonlySet<string> = new Set([
  'Inter',
  'Roboto',
  'Montserrat',
  'Poppins',
  'Be Vietnam Pro',
  'Noto Sans',
  'Noto Serif',
  'Playfair Display',
  'Dancing Script',
  'Great Vibes',
  'Lora',
  'Cormorant Garamond',
]);

export const THEME_SECURITY_LIMITS = {
  MAX_URL_LENGTH: 2048,
  MAX_BORDER_RADIUS: 100,
  MAX_FONT_SIZE: 120,
  MIN_FONT_SIZE: 8,
  MAX_TEXT_LENGTH: 5000,
} as const;

export const HEX_COLOR_PATTERN =
  /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
