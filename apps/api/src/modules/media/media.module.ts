import { Module } from '@nestjs/common';

import { StorageModule } from './storage/storage.module';

import { MediaController } from './controllers/media.controller';

import { MediaService } from './services/media.service';

import { MediaUploadDevGuard } from './guards/media-upload-dev.guard';

@Module({
  imports: [StorageModule],

  controllers: [MediaController],

  providers: [MediaService, MediaUploadDevGuard],

  exports: [StorageModule],
})
export class MediaModule {}
