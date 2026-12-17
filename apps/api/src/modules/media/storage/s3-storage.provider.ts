import {
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  STORAGE_CONFIG,
  STORAGE_MAX_OBJECT_BYTES,
  STORAGE_READ_TTL_SECONDS,
  STORAGE_S3_CLIENT,
} from './storage.constants';
import type { StorageConfig } from './storage.config';
import type {
  StorageBucket,
  StorageImageMime,
  StorageObjectMetadata,
  StorageObjectRef,
  StorageProvider,
  StorageUploadInput,
} from './storage-provider.interface';
import { assertImageMime, assertStorageKey } from './storage-key.util';

@Injectable()
export class S3StorageProvider implements StorageProvider, OnModuleDestroy {
  constructor(
    @Inject(STORAGE_CONFIG) private readonly config: StorageConfig,
    @Inject(STORAGE_S3_CLIENT) private readonly client: S3Client,
  ) {}

  private bucket(value: StorageBucket): string {
    if (value === 'private') return this.config.privateBucket;
    if (value === 'public') return this.config.publicBucket;
    throw new Error('Invalid storage bucket');
  }

  private cacheControl(bucket: StorageBucket): string {
    // No long-lived public caching before publication cleanup is implemented.
    return bucket === 'private' ? 'private, no-store' : 'public, max-age=300';
  }

  async upload(input: StorageUploadInput): Promise<void> {
    assertStorageKey(input.key);
    assertImageMime(input.contentType);
    if (
      !Buffer.isBuffer(input.body) ||
      input.body.length < 1 ||
      input.body.length > STORAGE_MAX_OBJECT_BYTES
    )
      throw new Error('Invalid object size');
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket(input.bucket),
        Key: input.key,
        Body: input.body,
        ContentType: input.contentType,
        ContentLength: input.body.length,
        CacheControl: this.cacheControl(input.bucket),
        IfNoneMatch: '*', // Prevent accidental overwrites at an existing key.
      }),
    );
  }

  async head(ref: StorageObjectRef): Promise<StorageObjectMetadata | null> {
    assertStorageKey(ref.key);
    const bucket = this.bucket(ref.bucket);
    try {
      const result = await this.client.send(
        new HeadObjectCommand({ Bucket: bucket, Key: ref.key }),
      );
      if (result.ContentLength === undefined)
        throw new Error('Storage did not return ContentLength');
      return {
        sizeBytes: result.ContentLength,
        contentType: result.ContentType,
        etag: result.ETag,
      };
    } catch (error: unknown) {
      const e = error as {
        name?: string;
        $metadata?: { httpStatusCode?: number };
      } | null;
      // Generic HTTP 404 can also be returned when a bucket is missing.
      // Never interpret authentication, rate-limit or transient failures as absent.
      if (
        e?.name !== 'NoSuchBucket' &&
        (e?.name === 'NotFound' ||
          e?.name === 'NoSuchKey' ||
          e?.$metadata?.httpStatusCode === 404)
      ) {
        return null;
      }
      throw error;
    }
  }

  async exists(ref: StorageObjectRef): Promise<boolean> {
    return (await this.head(ref)) !== null;
  }

  async delete(ref: StorageObjectRef): Promise<void> {
    assertStorageKey(ref.key);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket(ref.bucket),
        Key: ref.key,
      }),
    );
  }

  async copyToPublic(
    privateKey: string,
    publicKey: string,
    contentType: StorageImageMime,
  ): Promise<void> {
    assertStorageKey(privateKey);
    assertStorageKey(publicKey);
    assertImageMime(contentType);
    // The caller must use a fresh, random public key for every publication/replacement.
    // CopyObject does not provide portable destination create-only semantics.
    await this.client.send(
      new CopyObjectCommand({
        Bucket: this.config.publicBucket,
        Key: publicKey,
        CopySource: this.config.privateBucket + '/' + privateKey,
        MetadataDirective: 'REPLACE',
        ContentType: contentType,
        CacheControl: this.cacheControl('public'),
      }),
    );
  }

  async getSignedReadUrl(
    privateKey: string,
    expiresIn = STORAGE_READ_TTL_SECONDS,
  ): Promise<string> {
    assertStorageKey(privateKey);
    if (!Number.isInteger(expiresIn) || expiresIn < 60 || expiresIn > 900) {
      throw new Error('Signed URL TTL must be 60–900 seconds');
    }
    // No existence/ownership check here: MediaService must authorize and resolve the key.
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.config.privateBucket,
        Key: privateKey,
      }),
      { expiresIn },
    );
  }

  getPublicUrl(publicKey: string): string {
    assertStorageKey(publicKey);
    if (!this.config.publicBaseUrl) {
      throw new InternalServerErrorException(
        'Chưa cấu hình S3_PUBLIC_BASE_URL',
      );
    }
    return this.config.publicBaseUrl + '/' + publicKey;
  }

  onModuleDestroy(): void {
    this.client.destroy();
  }
}
