import { buildStorageConfig } from './storage.config';
import { assertStorageKey } from './storage-key.util';

const env = () => ({
  STORAGE_PROVIDER: 's3',
  S3_REGION: 'auto',
  S3_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
  S3_ACCESS_KEY_ID: 'fake-access',
  S3_SECRET_ACCESS_KEY: 'fake-secret',
  S3_PRIVATE_BUCKET: 'momentify-private',
  S3_PUBLIC_BUCKET: 'momentify-public',
  S3_PUBLIC_BASE_URL: 'https://media.example.com/',
});

describe('Storage config and keys', () => {
  it('normalizes HTTPS origins and keeps the buckets separate', () => {
    const values: Record<string, string> = env();
    expect(buildStorageConfig((key) => values[key])).toMatchObject({
      endpoint: values.S3_ENDPOINT,
      publicBaseUrl: 'https://media.example.com',
      privateBucket: 'momentify-private',
      publicBucket: 'momentify-public',
    });
  });

  it('allows public delivery to remain disabled during setup', () => {
    const values: Record<string, string> = { ...env(), S3_PUBLIC_BASE_URL: '' };
    expect(
      buildStorageConfig((key) => values[key]).publicBaseUrl,
    ).toBeUndefined();
  });

  it.each([
    ['STORAGE_PROVIDER', 'local'],
    ['S3_ACCESS_KEY_ID', ''],
    ['S3_SECRET_ACCESS_KEY', ''],
    ['S3_ENDPOINT', 'http://account.example'],
    ['S3_ENDPOINT', 'https://user:secret@account.example'],
    ['S3_ENDPOINT', 'https://account.example/path'],
    ['S3_ENDPOINT', 'https://account.example?key=x'],
    ['S3_REGION', 'auto\n'],
    ['S3_PUBLIC_BUCKET', 'momentify-private'],
    ['S3_PRIVATE_BUCKET', 'bad/bucket'],
    ['S3_PUBLIC_BASE_URL', 'https://account.r2.cloudflarestorage.com'],
  ])('rejects invalid %s without leaking its value', (key, value) => {
    const values: Record<string, string> = { ...env(), [key]: value };
    expect(() => buildStorageConfig((name) => values[name])).toThrow();
  });

  it.each([
    '../a.webp',
    'users/../a.webp',
    '/a.webp',
    'a//b.webp',
    'a%2fb.webp',
    'a\\b.webp',
    'a.webp?x=1',
    'a.webp\n',
    'a'.repeat(513),
  ])('rejects invalid key %#', (key) =>
    expect(() => assertStorageKey(key)).toThrow(),
  );
  it('allows generated image keys', () =>
    expect(() => assertStorageKey('users/abc/images/uuid.webp')).not.toThrow());
});
