import type { StorageImageMime } from './storage-provider.interface';

export function assertStorageKey(key: unknown): asserts key is string {
  // Server-generated ASCII keys only; never accept filenames or paths directly from clients.
  if (
    typeof key !== 'string' ||
    key.length < 1 ||
    key.length > 512 ||
    /[^a-zA-Z0-9._/-]/.test(key) ||
    !key
      .split('/')
      .every((segment) => /^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,127}$/.test(segment))
  ) {
    throw new Error('Invalid storage key');
  }
}

export function assertImageMime(
  value: unknown,
): asserts value is StorageImageMime {
  if (
    value !== 'image/jpeg' &&
    value !== 'image/png' &&
    value !== 'image/webp'
  ) {
    throw new Error('Unsupported storage MIME type');
  }
}
