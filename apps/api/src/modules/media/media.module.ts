import { Module } from '@nestjs/common';

import { StorageModule } from './storage/storage.module';

import { MediaController } from './controllers/media.controller';

import { MediaService } from './services/media.service';

import { MediaUploadDevGuard } from './guards/media-upload-dev.guard';

import { MediaUploadLimitInterceptor } from './interceptors/media-upload-limit.interceptor';

@Module({
  imports: [StorageModule],

  controllers: [MediaController],

  providers: [MediaService, MediaUploadDevGuard, MediaUploadLimitInterceptor],

  exports: [StorageModule],
})
export class MediaModule {}
