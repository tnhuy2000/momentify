import { Module } from '@nestjs/common';

import { StorageModule } from './storage/storage.module';

import { MediaController } from './controllers/media.controller';

import { MediaService } from './services/media.service';

import { MediaUploadDevGuard } from './guards/media-upload-dev.guard';

import { MediaUploadLimitInterceptor } from './interceptors/media-upload-limit.interceptor';

import { ImageOptimizationService } from './services/image-optimization.service';

import { MediaManagementController } from './controllers/media-management.controller';

import { AdminMediaController } from './controllers/admin-media.controller';

import { MediaManagementService } from './services/media-management.service';

import { MediaReferenceService } from './services/media-reference.service';

@Module({
  imports: [StorageModule],

  controllers: [
    MediaController,
    MediaManagementController,
    AdminMediaController,
  ],

  providers: [
    MediaService,
    MediaUploadDevGuard,
    MediaUploadLimitInterceptor,
    ImageOptimizationService,
    MediaManagementService,
    MediaReferenceService,
  ],

  exports: [StorageModule],
})
export class MediaModule {}
