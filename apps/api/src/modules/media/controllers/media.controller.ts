import {
  Controller,
  Header,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { MEDIA_UPLOAD_MAX_BYTES } from '../constants/media-upload.constants';
import { MediaUploadDevGuard } from '../guards/media-upload-dev.guard';
import { MediaService } from '../services/media.service';

type AuthenticatedRequest = { user?: { id?: string } };

@Controller('media')
@UseGuards(MediaUploadDevGuard, AuthGuard('jwt'))
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('upload')
  @Header('Cache-Control', 'private, no-store')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      // Multer may reject at the exact limit; the service enforces <= 5 MiB.
      limits: {
        fileSize: MEDIA_UPLOAD_MAX_BYTES + 1,
        files: 1,
        fields: 0,
        parts: 2,
      },
    }),
  )
  upload(
    @Req() request: AuthenticatedRequest,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.mediaService.uploadImage(request.user?.id ?? '', file);
  }
}
