import { BadRequestException } from '@nestjs/common';
import { validateProjectData } from '../../projects/utils/project-data.util';

type FieldKind = 'text' | 'url' | 'url-list' | 'age' | 'datetime';
type PublicValue = string | number | string[];

// Server-owned registry. Never let user-provided schema choose arbitrary paths.
const SECTION_FIELDS = {
  'wedding-hero': {
    groomName: 'text',
    brideName: 'text',
    title: 'text',
    subtitle: 'text',
    coverImage: 'url',
  },
  'birthday-hero': {
    birthdayName: 'text',
    age: 'age',
    title: 'text',
    subtitle: 'text',
    coverImage: 'url',
  },
  'baby-hero': {
    babyName: 'text',
    title: 'text',
    subtitle: 'text',
    coverImage: 'url',
  },
  'event-info': {
    eventName: 'text',
    eventDate: 'text',
    eventTime: 'text',
    venue: 'text',
    address: 'text',
    location: 'text',
    mapUrl: 'url',
  },
  gallery: { photos: 'url-list' },
  message: { message: 'text' },
  countdown: { eventDateTime: 'datetime' },
  music: { musicUrl: 'url' },
} satisfies Record<string, Record<string, FieldKind>>;

export type InvitationSectionType = keyof typeof SECTION_FIELDS;
export type InvitationRenderData = {
  schema: {
    schemaVersion: 1;
    sections: Array<{ id: string; type: InvitationSectionType }>;
  };
  styles: Record<string, string>;
  data: Record<string, PublicValue>;
};

const colorFields = [
  'primaryColor',
  'secondaryColor',
  'accentColor',
  'backgroundColor',
  'textColor',
] as const;
const fonts = new Set([
  'serif',
  'sans-serif',
  'Inter',
  'Lora',
  'Montserrat',
  'Playfair Display',
  'Be Vietnam Pro',
]);

function invalid(): never {
  throw new BadRequestException('Dữ liệu render không hợp lệ');
}
function record(value: unknown): Record<string, unknown> {
  return validateProjectData(value) as Record<string, unknown>;
}

function url(value: unknown): string {
  // URLs are never fetched server-side. Only absolute HTTPS browser URLs.
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    !/^https:\/\//i.test(value) ||
    /[\u0000-\u0020\u007f\\]/.test(value)
  ) {
    return invalid();
  }
  try {
    const parsed = new URL(value);
    if (
      parsed.protocol !== 'https:' ||
      !parsed.hostname ||
      parsed.username ||
      parsed.password
    )
      return invalid();
    return parsed.toString();
  } catch {
    return invalid();
  }
}

function field(kind: FieldKind, value: unknown): PublicValue {
  switch (kind) {
    case 'text':
      if (typeof value !== 'string' || value.length > 4000) return invalid();
      return value; // Plain text; renderer must escape by context.
    case 'age':
      if (
        typeof value !== 'number' ||
        !Number.isInteger(value) ||
        value < 0 ||
        value > 150
      )
        return invalid();
      return value;
    case 'url':
      return url(value);
    case 'url-list':
      if (!Array.isArray(value) || value.length > 30) return invalid();
      return value.map(url);
    case 'datetime':
      if (
        typeof value !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(
          value,
        ) ||
        !Number.isFinite(Date.parse(value))
      )
        return invalid();
      return new Date(value).toISOString();
  }
}

function publicStyles(raw: unknown): Record<string, string> {
  if (raw === null) return {};
  const styles = record(raw);
  const result: Record<string, string> = {};
  for (const key of colorFields) {
    const value = styles[key];
    if (value === undefined || value === null) continue;
    if (
      typeof value !== 'string' ||
      !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)
    )
      return invalid();
    result[key] = value;
  }
  if (styles.fontFamily !== undefined && styles.fontFamily !== null) {
    if (typeof styles.fontFamily !== 'string' || !fonts.has(styles.fontFamily))
      return invalid();
    result.fontFamily = styles.fontFamily;
  }
  return result;
}

/** Build an explicit, bounded public projection from persisted JSON, never a raw merge. */
export function buildInvitationRenderData(
  schema: unknown,
  styles: unknown,
  projectData: unknown,
): InvitationRenderData {
  const src = record(schema);
  const values = record(projectData);
  if (
    src.schemaVersion !== 1 ||
    !Array.isArray(src.sections) ||
    src.sections.length < 1 ||
    src.sections.length > 50
  )
    return invalid();

  const seen = new Set<string>();
  const sections: InvitationRenderData['schema']['sections'] = [];
  const data: InvitationRenderData['data'] = {};

  for (const raw of src.sections) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid();
    const section = raw as Record<string, unknown>;
    const { id, type } = section;
    if (
      typeof id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,80}$/.test(id) ||
      seen.has(id) ||
      typeof type !== 'string'
    )
      return invalid();
    seen.add(id);

    // Disabled/hidden sections cannot expose their data unless an active
    // section independently uses the same allowed key.
    for (const flag of ['enabled', 'visible', 'hidden']) {
      if (section[flag] !== undefined && typeof section[flag] !== 'boolean')
        return invalid();
    }
    if (
      section.enabled === false ||
      section.visible === false ||
      section.hidden === true
    )
      continue;

    if (!Object.hasOwn(SECTION_FIELDS, type)) return invalid();
    const kind = type as InvitationSectionType;
    sections.push({ id, type: kind });
    const fields: Record<string, FieldKind> = SECTION_FIELDS[kind];
    for (const [key, rule] of Object.entries(fields)) {
      if (
        !Object.hasOwn(values, key) ||
        values[key] === null ||
        values[key] === undefined
      )
        continue;
      data[key] = field(rule, values[key]);
    }
  }
  if (sections.length === 0) return invalid();

  return {
    schema: { schemaVersion: 1, sections },
    styles: publicStyles(styles),
    data,
  };
}
