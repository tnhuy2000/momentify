export type StorageBucket = 'private' | 'public';
export type StorageImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface StorageObjectRef {
  bucket: StorageBucket;
  key: string;
}

export interface StorageObjectMetadata {
  sizeBytes: number;
  contentType?: string;
  etag?: string;
}

export interface StorageUploadInput extends StorageObjectRef {
  body: Buffer;
  contentType: StorageImageMime;
}

export interface StorageProvider {
  upload(input: StorageUploadInput): Promise<void>;
  head(ref: StorageObjectRef): Promise<StorageObjectMetadata | null>;
  exists(ref: StorageObjectRef): Promise<boolean>;
  delete(ref: StorageObjectRef): Promise<void>;
  copyToPublic(
    privateKey: string,
    publicKey: string,
    contentType: StorageImageMime,
  ): Promise<void>;
  getSignedReadUrl(privateKey: string, expiresIn?: number): Promise<string>;
  getPublicUrl(publicKey: string): string;
}
