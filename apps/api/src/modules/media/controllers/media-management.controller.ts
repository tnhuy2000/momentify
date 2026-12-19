import {
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { QueryMediaDto } from '../dto/query-media.dto';
import { MediaUploadDevGuard } from '../guards/media-upload-dev.guard';
import { MediaManagementService } from '../services/media-management.service';

type AuthenticatedRequest = { user?: { id?: string } };

@Controller('media')
@UseGuards(MediaUploadDevGuard, AuthGuard('jwt'))
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class MediaManagementController {
  constructor(private readonly media: MediaManagementService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthenticatedRequest, @Query() query: QueryMediaDto) {
    return this.media.findAllMine(req.user?.id ?? '', query);
  }

  @Get(':id/preview')
  @Header('Cache-Control', 'private, no-store')
  preview(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.media.previewMine(req.user?.id ?? '', id);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  detail(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.media.findOneMine(req.user?.id ?? '', id);
  }

  @Delete(':id')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  archive(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.media.archiveMine(req.user?.id ?? '', id);
  }

  @Patch(':id/restore')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  restore(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.media.restoreMine(req.user?.id ?? '', id);
  }
}
