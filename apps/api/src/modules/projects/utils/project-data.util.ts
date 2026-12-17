import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export const PROJECT_DATA_MAX_BYTES = 256 * 1024;
export const PROJECT_DATA_MAX_DEPTH = 15;
export const PROJECT_DATA_MAX_NODES = 20_000;

const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
// PostgreSQL JSONB cannot store NUL or unpaired UTF-16 surrogate code units.
const INVALID_UNICODE = /[\u0000\p{Surrogate}]/u;
const UNSAFE_PREFIX = /^(?:javascript|vbscript|data|file|blob):/i;

function invalid(message: string): never {
  throw new BadRequestException(message);
}

function isPlainJsonObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Structural/resource validation for Project.data (not a full Theme schema).
 * Strings are content, not HTML/code. Theme Engine must still use safe
 * text rendering and validate URL/style/section-specific fields.
 */
export function validateProjectData(value: unknown): Prisma.InputJsonObject {
  if (!isPlainJsonObject(value)) {
    invalid('Dữ liệu thiệp phải là một JSON object');
  }

  const ancestors = new WeakSet<object>();
  let nodes = 0;
  let minimumBytes = 0;

  function addBytes(value: string) {
    minimumBytes += Buffer.byteLength(value, 'utf8');
    if (minimumBytes > PROJECT_DATA_MAX_BYTES) {
      invalid('Dữ liệu thiệp vượt quá 256 KiB');
    }
  }

  function visit(node: unknown, depth: number): void {
    if (++nodes > PROJECT_DATA_MAX_NODES) {
      invalid('Dữ liệu thiệp có quá nhiều phần tử');
    }
    if (depth > PROJECT_DATA_MAX_DEPTH) {
      invalid('Dữ liệu thiệp lồng quá sâu');
    }

    if (node === null || typeof node === 'boolean') return;

    if (typeof node === 'number') {
      if (!Number.isFinite(node)) invalid('Dữ liệu thiệp chứa số không hợp lệ');
      return;
    }

    if (typeof node === 'string') {
      addBytes(node);
      if (INVALID_UNICODE.test(node))
        invalid('Dữ liệu thiệp chứa ký tự không hợp lệ');
      // Catch common obfuscation using control characters around URL schemes.
      const normalized = node.replace(/[\u0000-\u0020\u007f]/g, '');
      if (UNSAFE_PREFIX.test(normalized)) {
        invalid('Dữ liệu thiệp chứa URL không được phép');
      }
      return;
    }

    if (typeof node !== 'object')
      invalid('Dữ liệu thiệp không phải JSON hợp lệ');
    if (ancestors.has(node)) invalid('Dữ liệu thiệp chứa tham chiếu vòng');
    ancestors.add(node);

    if (Array.isArray(node)) {
      if (Object.getPrototypeOf(node) !== Array.prototype) {
        invalid('Dữ liệu thiệp chứa kiểu mảng không hợp lệ');
      }
      if (node.length > PROJECT_DATA_MAX_NODES) {
        invalid('Dữ liệu thiệp có quá nhiều phần tử');
      }
      // JSON arrays must contain only indexed values; no holes/getters/extras.
      if (Reflect.ownKeys(node).length !== node.length + 1) {
        invalid('Dữ liệu thiệp chứa mảng không hợp lệ');
      }
      for (let i = 0; i < node.length; i++) {
        const descriptor = Object.getOwnPropertyDescriptor(node, String(i));
        if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
          invalid('Dữ liệu thiệp chứa mảng không hợp lệ');
        }
        visit(descriptor.value, depth + 1);
      }
    } else {
      if (!isPlainJsonObject(node))
        invalid('Dữ liệu thiệp chứa kiểu object không hợp lệ');
      for (const key of Reflect.ownKeys(node)) {
        if (typeof key !== 'string')
          invalid('Dữ liệu thiệp chứa khóa không hợp lệ');
        if (FORBIDDEN_KEYS.has(key) || INVALID_UNICODE.test(key)) {
          invalid('Dữ liệu thiệp chứa khóa không được phép');
        }
        addBytes(key);
        const descriptor = Object.getOwnPropertyDescriptor(node, key);
        if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
          invalid('Dữ liệu thiệp chứa thuộc tính không hợp lệ');
        }
        visit(descriptor.value, depth + 1);
      }
    }

    ancestors.delete(node);
  }

  visit(value, 0);

  // The traversal above bounds depth, nodes and raw text. The exact encoded
  // size also counts JSON punctuation and escaped characters.
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized, 'utf8') > PROJECT_DATA_MAX_BYTES) {
    invalid('Dữ liệu thiệp vượt quá 256 KiB');
  }

  // Return a detached JSON snapshot, not a reference to mutable caller data.
  return JSON.parse(serialized) as Prisma.InputJsonObject;
}

/**
 * Reads a snapshot of the selected version's default content.
 * No references to the theme's currentVersionId are used after creation.
 */
export function getDefaultProjectData(schema: unknown): Prisma.InputJsonObject {
  if (!isPlainJsonObject(schema)) {
    invalid('ThemeVersion không có schema hợp lệ');
  }
  const descriptor = Object.getOwnPropertyDescriptor(schema, 'defaultData');
  if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
    invalid('ThemeVersion không có defaultData hợp lệ');
  }
  return validateProjectData(descriptor.value);
}
