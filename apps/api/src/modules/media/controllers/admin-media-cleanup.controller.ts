import {
  Controller,
  DefaultValuePipe,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { MediaUploadDevGuard } from '../guards/media-upload-dev.guard';
import { MediaCleanupService } from '../services/media-cleanup.service';

type AuthenticatedRequest = { user?: { id?: string } };

@Controller('admin/media-cleanup')
@UseGuards(MediaUploadDevGuard, AuthGuard('jwt'))
@Throttle({ default: { limit: 10, ttl: 60_000 } })
export class AdminMediaCleanupController {
  constructor(private readonly cleanup: MediaCleanupService) {}

  @Get('candidates')
  @Header('Cache-Control', 'private, no-store')
  candidates(
    @Req() req: AuthenticatedRequest,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
  ) {
    return this.cleanup.listCandidates(req.user?.id ?? '', page);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  inspect(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.cleanup.inspectAdmin(req.user?.id ?? '', id);
  }
}
