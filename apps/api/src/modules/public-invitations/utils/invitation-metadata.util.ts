import { InternalServerErrorException } from '@nestjs/common';
import type { InvitationRenderData } from './invitation-render.util';

export type SocialPreviewOptions = {
  mode: 'personalized' | 'generic';
  imageOrigins: ReadonlySet<string>;
  defaultImage?: string;
};

export type InvitationMetadata = {
  slug: string;
  title: string;
  description: string;
  canonicalUrl: string;
  openGraph: {
    title: string;
    description: string;
    url: string;
    type: 'website';
    siteName: 'Momentify';
    locale: 'vi_VN';
    images: Array<{ url: string; alt: string }>;
  };
  twitter: {
    card: 'summary_large_image' | 'summary';
    title: string;
    description: string;
    images: string[];
  };
  robots: { index: false; follow: false };
};

function httpsUrl(value: unknown): URL | undefined {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    !/^https:\/\//i.test(value) ||
    /[\u0000-\u0020\u007f\\?#]/.test(value)
  )
    return;
  try {
    const url = new URL(value);
    if (
      url.protocol === 'https:' &&
      url.hostname &&
      !url.username &&
      !url.password
    )
      return url;
  } catch {
    return;
  }
}

export function parseSocialPreviewOptions(
  rawMode?: string,
  rawOrigins?: string,
  rawDefaultImage?: string,
): SocialPreviewOptions {
  const mode = rawMode?.trim() || 'personalized';
  if (mode !== 'personalized' && mode !== 'generic') {
    throw new InternalServerErrorException(
      'PUBLIC_INVITATION_SOCIAL_PREVIEW_MODE không hợp lệ',
    );
  }
  const imageOrigins = new Set<string>();
  for (const raw of rawOrigins?.trim() ? rawOrigins.split(',') : []) {
    const url = httpsUrl(raw.trim());
    if (!url || url.pathname !== '/') {
      throw new InternalServerErrorException(
        'PUBLIC_INVITATION_OG_IMAGE_ORIGINS không hợp lệ',
      );
    }
    imageOrigins.add(url.origin);
  }
  const defaultImage = rawDefaultImage?.trim()
    ? httpsUrl(rawDefaultImage.trim())
    : undefined;
  if (rawDefaultImage?.trim() && !defaultImage) {
    throw new InternalServerErrorException(
      'PUBLIC_INVITATION_DEFAULT_OG_IMAGE_URL không hợp lệ',
    );
  }
  return { mode, imageOrigins, defaultImage: defaultImage?.toString() };
}

function text(value: unknown, limit: number): string {
  if (typeof value !== 'string') return '';
  const clean = value
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(clean).slice(0, limit).join('').trim();
}

function dateLabel(value: unknown): string {
  if (typeof value !== 'string') return '';
  const input = value.trim();
  let iso = '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(input)) iso = input;
  else if (/^\d{2}\/\d{2}\/\d{4}$/.test(input)) {
    const [d, m, y] = input.split('/');
    iso = [y, m, d].join('-');
  }
  if (!iso) return '';
  const parsed = new Date(iso + 'T00:00:00Z');
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== iso
  )
    return '';
  return iso.split('-').reverse().join('/');
}

function allowedImage(
  value: unknown,
  options: SocialPreviewOptions,
): string | undefined {
  const url = httpsUrl(value);
  return url && options.imageOrigins.has(url.origin)
    ? url.toString()
    : undefined;
}

export function buildInvitationMetadata(
  slug: string,
  canonicalUrl: string,
  render: InvitationRenderData,
  options: SocialPreviewOptions,
): InvitationMetadata {
  let title = 'Thiệp mời – Momentify';
  let description =
    'Trân trọng kính mời bạn đến chung vui trong ngày đặc biệt của chúng tôi.';
  let image: string | undefined;
  if (options.mode === 'personalized') {
    const hero = render.schema.sections.find(
      (section) =>
        section.type === 'wedding-hero' ||
        section.type === 'birthday-hero' ||
        section.type === 'baby-hero',
    );
    const { data } = render;
    if (hero?.type === 'wedding-hero') {
      const names = [text(data.groomName, 48), text(data.brideName, 48)]
        .filter(Boolean)
        .join(' & ');
      title = names ? names + ' – Thiệp cưới' : 'Thiệp cưới – Momentify';
    } else if (hero?.type === 'birthday-hero') {
      const name = text(data.birthdayName, 64);
      title = name
        ? name + ' – Thiệp sinh nhật'
        : 'Thiệp sinh nhật – Momentify';
    } else if (hero?.type === 'baby-hero') {
      const name = text(data.babyName, 64);
      title = name ? name + ' – Thiệp mừng bé' : 'Thiệp mừng bé – Momentify';
    }
    if (
      render.schema.sections.some((section) => section.type === 'event-info')
    ) {
      const date = dateLabel(data.eventDate);
      if (date) description = 'Ngày ' + date + '. ' + description;
    }
    if (hero) image = allowedImage(data.coverImage, options);
    if (
      !image &&
      render.schema.sections.some((section) => section.type === 'gallery') &&
      Array.isArray(data.photos)
    ) {
      for (const photo of data.photos) {
        image = allowedImage(photo, options);
        if (image) break;
      }
    }
  }
  image ??= options.defaultImage;
  return {
    slug,
    title,
    description,
    canonicalUrl,
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      type: 'website',
      siteName: 'Momentify',
      locale: 'vi_VN',
      images: image ? [{ url: image, alt: title }] : [],
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title,
      description,
      images: image ? [image] : [],
    },
    robots: { index: false, follow: false },
  };
}
