import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { S3Client } from '@aws-sdk/client-s3';
import {
  STORAGE_CONFIG,
  STORAGE_PROVIDER,
  STORAGE_S3_CLIENT,
} from './storage.constants';
import { buildStorageConfig } from './storage.config';
import type { StorageConfig } from './storage.config';
import { S3StorageProvider } from './s3-storage.provider';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: STORAGE_CONFIG,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        buildStorageConfig((name) => config.get(name)),
    },
    {
      provide: STORAGE_S3_CLIENT,
      inject: [STORAGE_CONFIG],
      useFactory: (config: StorageConfig) =>
        new S3Client({
          region: config.region,
          endpoint: config.endpoint,
          credentials: {
            accessKeyId: config.accessKeyId,
            secretAccessKey: config.secretAccessKey,
          },
          forcePathStyle: true,
          requestChecksumCalculation: 'WHEN_REQUIRED',
          responseChecksumValidation: 'WHEN_REQUIRED',
          maxAttempts: 3,
        }),
    },
    S3StorageProvider,
    { provide: STORAGE_PROVIDER, useExisting: S3StorageProvider },
  ],
  exports: [STORAGE_PROVIDER],
})
export class StorageModule {}
