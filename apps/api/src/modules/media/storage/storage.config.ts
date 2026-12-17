export interface StorageConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  privateBucket: string;
  publicBucket: string;
  publicBaseUrl?: string;
}

export function buildStorageConfig(
  get: (name: string) => unknown,
): StorageConfig {
  function required(name: string): string {
    const value = get(name);
    if (
      typeof value !== 'string' ||
      !value.trim() ||
      value !== value.trim() ||
      /[\u0000-\u0020\u007f]/.test(value)
    ) {
      throw new Error('Missing or invalid storage config: ' + name);
    }
    return value;
  }

  function httpsOrigin(name: string, value: string): string {
    try {
      if (
        !/^https:\/\//i.test(value) ||
        /[\u0000-\u0020\u007f\\?#]/.test(value)
      )
        throw new Error();
      const url = new URL(value);
      if (
        url.protocol !== 'https:' ||
        !url.hostname ||
        url.username ||
        url.password ||
        url.pathname !== '/'
      ) {
        throw new Error();
      }
      return url.origin;
    } catch {
      throw new Error('Invalid HTTPS origin: ' + name);
    }
  }

  function bucket(name: string): string {
    const value = required(name);
    // Portable subset of S3 bucket names (no dots).
    if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(value)) {
      throw new Error('Invalid bucket name: ' + name);
    }
    return value;
  }

  const privateBucket = bucket('S3_PRIVATE_BUCKET');
  const publicBucket = bucket('S3_PUBLIC_BUCKET');
  if (privateBucket === publicBucket)
    throw new Error('Storage buckets must be distinct');

  const region = required('S3_REGION');
  if (!/^[a-z0-9-]{1,64}$/.test(region)) throw new Error('Invalid S3_REGION');
  if (get('STORAGE_PROVIDER') !== 's3')
    throw new Error('STORAGE_PROVIDER must be s3');

  const rawPublic = get('S3_PUBLIC_BASE_URL');
  const publicBaseUrl =
    rawPublic === undefined || rawPublic === ''
      ? undefined
      : httpsOrigin('S3_PUBLIC_BASE_URL', required('S3_PUBLIC_BASE_URL'));

  const endpoint = httpsOrigin('S3_ENDPOINT', required('S3_ENDPOINT'));
  if (publicBaseUrl === endpoint)
    throw new Error('S3_PUBLIC_BASE_URL must not be the S3 API endpoint');

  return {
    endpoint,
    region,
    privateBucket,
    publicBucket,
    publicBaseUrl,
    accessKeyId: required('S3_ACCESS_KEY_ID'),
    secretAccessKey: required('S3_SECRET_ACCESS_KEY'),
  };
}
