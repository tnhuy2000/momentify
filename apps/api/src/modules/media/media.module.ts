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

import { MediaQuotaService } from './services/media-quota.service';
import { ProjectMediaService } from './services/project-media.service';
import { MediaCleanupService } from './services/media-cleanup.service';

import { MediaQuotaController } from './controllers/media-quota.controller';
import { ProjectMediaController } from './controllers/project-media.controller';
import { AdminMediaCleanupController } from './controllers/admin-media-cleanup.controller';

@Module({
  imports: [StorageModule],

  controllers: [
    MediaController,
    MediaManagementController,
    AdminMediaController,
    MediaQuotaController,
    ProjectMediaController,
    AdminMediaCleanupController,
  ],

  providers: [
    MediaService,
    MediaUploadDevGuard,
    MediaUploadLimitInterceptor,
    ImageOptimizationService,
    MediaManagementService,
    MediaReferenceService,
    MediaQuotaService,
    ProjectMediaService,
    MediaCleanupService,
  ],

  exports: [StorageModule],
})
export class MediaModule {}
