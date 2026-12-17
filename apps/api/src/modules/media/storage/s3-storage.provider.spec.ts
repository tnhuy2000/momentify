import {
  CopyObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { S3StorageProvider } from './s3-storage.provider';
import type { StorageConfig } from './storage.config';

const config: StorageConfig = {
  endpoint: 'https://account.r2.cloudflarestorage.com',
  region: 'auto',
  accessKeyId: 'fake-access',
  secretAccessKey: 'fake-secret',
  privateBucket: 'momentify-private',
  publicBucket: 'momentify-public',
  publicBaseUrl: 'https://media.example.com',
};

describe('S3StorageProvider', () => {
  let commands: unknown[];
  let result: unknown;
  let failure: unknown;
  const client = {
    send: async (command: unknown) => {
      commands.push(command);
      if (failure) throw failure;
      return result;
    },
    destroy: () => undefined,
  } as unknown as S3Client;
  const provider = new S3StorageProvider(config, client);
  const ref = { bucket: 'private', key: 'users/abc/images/uuid.webp' } as const;

  beforeEach(() => {
    commands = [];
    result = {};
    failure = undefined;
  });

  it('uploads private objects with explicit content type and no-store', async () => {
    const body = Buffer.from('test'); // Storage layer does not decode images.
    await provider.upload({ ...ref, body, contentType: 'image/webp' });
    expect(commands[0]).toBeInstanceOf(PutObjectCommand);
    expect((commands[0] as PutObjectCommand).input).toMatchObject({
      Bucket: config.privateBucket,
      Key: ref.key,
      Body: body,
      ContentType: 'image/webp',
      ContentLength: body.length,
      CacheControl: 'private, no-store',
      IfNoneMatch: '*',
    });
  });

  it('rejects invalid keys and oversized input before sending anything', async () => {
    await expect(
      provider.upload({
        ...ref,
        body: Buffer.alloc(5 * 1024 * 1024 + 1),
        contentType: 'image/webp',
      }),
    ).rejects.toThrow();
    await expect(provider.delete({ ...ref, key: '../bad' })).rejects.toThrow();
    expect(commands).toHaveLength(0);
  });

  it('returns metadata from HeadObject', async () => {
    result = { ContentLength: 42, ContentType: 'image/webp', ETag: 'test' };
    await expect(provider.head(ref)).resolves.toEqual({
      sizeBytes: 42,
      contentType: 'image/webp',
      etag: 'test',
    });
    expect(commands[0]).toBeInstanceOf(HeadObjectCommand);
  });

  it('returns false for a missing object', async () => {
    failure = Object.assign(new Error(), {
      name: 'NotFound',
      $metadata: { httpStatusCode: 404 },
    });
    await expect(provider.exists(ref)).resolves.toBe(false);
  });

  it.each([403, 429, 500])(
    'propagates HTTP %i instead of returning false',
    async (status) => {
      failure = Object.assign(new Error(), {
        $metadata: { httpStatusCode: status },
      });
      await expect(provider.exists(ref)).rejects.toBe(failure);
    },
  );

  it('does not hide explicit missing bucket errors', async () => {
    failure = Object.assign(new Error(), {
      name: 'NoSuchBucket',
      $metadata: { httpStatusCode: 404 },
    });
    await expect(provider.exists(ref)).rejects.toBe(failure);
  });

  it('deletes only the selected object', async () => {
    await provider.delete(ref);
    expect(commands[0]).toBeInstanceOf(DeleteObjectCommand);
    expect((commands[0] as DeleteObjectCommand).input).toEqual({
      Bucket: config.privateBucket,
      Key: ref.key,
    });
  });

  it('copies private to public under a fresh key and replaces cache policy', async () => {
    await provider.copyToPublic(
      ref.key,
      'invitations/random/image.webp',
      'image/webp',
    );
    expect(commands[0]).toBeInstanceOf(CopyObjectCommand);
    expect((commands[0] as CopyObjectCommand).input).toMatchObject({
      Bucket: config.publicBucket,
      Key: 'invitations/random/image.webp',
      CopySource: config.privateBucket + '/' + ref.key,
      MetadataDirective: 'REPLACE',
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=300',
    });
  });

  it('generates public URL only with configured delivery origin', () => {
    expect(provider.getPublicUrl('invitations/random/image.webp')).toBe(
      'https://media.example.com/invitations/random/image.webp',
    );
    expect(() =>
      new S3StorageProvider(
        { ...config, publicBaseUrl: undefined },
        client,
      ).getPublicUrl('a.webp'),
    ).toThrow();
  });

  it('rejects unsafe signed URL TTL without network requests', async () => {
    await expect(provider.getSignedReadUrl(ref.key, 86400)).rejects.toThrow();
  });

  it('generates a real signed GET locally using dummy credentials (no network)', async () => {
    const signingClient = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    try {
      const signed = new URL(
        await new S3StorageProvider(config, signingClient).getSignedReadUrl(
          ref.key,
        ),
      );
      expect(signed.origin).toBe(config.endpoint);
      expect(signed.pathname).toBe('/' + config.privateBucket + '/' + ref.key);
      expect(signed.searchParams.get('X-Amz-Expires')).toBe('300');
      expect(signed.searchParams.get('X-Amz-Signature')).toBeTruthy();
    } finally {
      signingClient.destroy();
    }
  });
});
