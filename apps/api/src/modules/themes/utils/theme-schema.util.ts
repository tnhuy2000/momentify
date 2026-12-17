import { BadRequestException } from '@nestjs/common';

const MAX_SCHEMA_BYTES = 256 * 1024;
const MAX_STYLES_BYTES = 64 * 1024;
const MAX_SECTIONS = 50;
const MAX_JSON_DEPTH = 15;
const MAX_JSON_NODES = 20000;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const IDENTIFIER_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;

function isJsonObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}

// ============================================================
// JSON SAFETY
// ============================================================

function assertSafeJson(
  value: unknown,
  maxBytes: number,
  fieldName: string,
): void {
  let nodeCount = 0;

  const visited = new WeakSet<object>();

  function walk(current: unknown, depth: number): void {
    nodeCount++;

    if (nodeCount > MAX_JSON_NODES) {
      throw new BadRequestException(`${fieldName} chứa quá nhiều phần tử`);
    }

    if (depth > MAX_JSON_DEPTH) {
      throw new BadRequestException(
        `${fieldName} vượt quá độ sâu JSON cho phép`,
      );
    }

    if (current === null || typeof current === 'boolean') {
      return;
    }

    if (typeof current === 'number') {
      if (!Number.isFinite(current)) {
        throw new BadRequestException(
          `${fieldName} chứa giá trị số không hợp lệ`,
        );
      }

      return;
    }

    if (typeof current === 'string') {
      if (/^\s*data:/i.test(current)) {
        throw new BadRequestException(
          `${fieldName} không được chứa Data URL hoặc Base64 media`,
        );
      }

      return;
    }

    if (Array.isArray(current) || isJsonObject(current)) {
      if (visited.has(current)) {
        throw new BadRequestException(
          `${fieldName} chứa tham chiếu JSON không hợp lệ`,
        );
      }

      visited.add(current);

      if (Array.isArray(current)) {
        for (const item of current) {
          walk(item, depth + 1);
        }
      } else {
        for (const [key, item] of Object.entries(current)) {
          if (FORBIDDEN_KEYS.has(key)) {
            throw new BadRequestException(
              `${fieldName} chứa key không được phép`,
            );
          }

          walk(item, depth + 1);
        }
      }

      visited.delete(current);

      return;
    }

    throw new BadRequestException(`${fieldName} chứa dữ liệu không hợp lệ`);
  }

  walk(value, 0);

  const bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');

  if (bytes > maxBytes) {
    throw new BadRequestException(
      `${fieldName} vượt quá ${maxBytes / 1024} KiB`,
    );
  }
}

// ============================================================
// THEME SCHEMA VALIDATION
// ============================================================

export function validateThemeSchema(schema: unknown): void {
  if (!isJsonObject(schema)) {
    throw new BadRequestException('Theme schema phải là JSON object');
  }

  assertSafeJson(schema, MAX_SCHEMA_BYTES, 'Theme schema');

  const { schemaVersion, sections, defaultData } = schema;

  if (schemaVersion !== 1) {
    throw new BadRequestException('Schema version chưa được hỗ trợ');
  }

  if (
    !Array.isArray(sections) ||
    sections.length === 0 ||
    sections.length > MAX_SECTIONS
  ) {
    throw new BadRequestException(
      `Theme phải có từ 1 đến ${MAX_SECTIONS} sections`,
    );
  }

  const sectionIds = new Set<string>();

  for (const section of sections) {
    if (!isJsonObject(section)) {
      throw new BadRequestException('Section phải là JSON object');
    }

    const { id, type } = section;

    if (typeof id !== 'string' || !IDENTIFIER_PATTERN.test(id)) {
      throw new BadRequestException('Section ID không hợp lệ');
    }

    if (typeof type !== 'string' || !IDENTIFIER_PATTERN.test(type)) {
      throw new BadRequestException('Section type không hợp lệ');
    }

    if (sectionIds.has(id)) {
      throw new BadRequestException(`Section ID bị trùng: ${id}`);
    }

    sectionIds.add(id);
  }

  if (!isJsonObject(defaultData)) {
    throw new BadRequestException('defaultData phải là JSON object');
  }
}

// ============================================================
// THEME STYLES VALIDATION
// ============================================================

export function validateThemeStyles(styles: unknown): void {
  if (styles === undefined || styles === null) {
    return;
  }

  if (!isJsonObject(styles)) {
    throw new BadRequestException('Theme styles phải là JSON object');
  }

  assertSafeJson(styles, MAX_STYLES_BYTES, 'Theme styles');
}
