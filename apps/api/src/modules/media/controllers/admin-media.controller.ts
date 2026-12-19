import {
  Controller,
  Get,
  Header,
  Param,
  Query,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { QueryAdminMediaDto } from '../dto/query-media.dto';
import { MediaUploadDevGuard } from '../guards/media-upload-dev.guard';
import { MediaManagementService } from '../services/media-management.service';

type AuthenticatedRequest = { user?: { id?: string } };

// Role is reloaded and enforced in service before querying media.
// No admin endpoint for issuing read URLs or deleting others' images.
@Controller('admin/media')
@UseGuards(MediaUploadDevGuard, AuthGuard('jwt'))
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class AdminMediaController {
  constructor(private readonly media: MediaManagementService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthenticatedRequest, @Query() query: QueryAdminMediaDto) {
    return this.media.findAllAdmin(req.user?.id ?? '', query);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  detail(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.media.findOneAdmin(req.user?.id ?? '', id);
  }
}
