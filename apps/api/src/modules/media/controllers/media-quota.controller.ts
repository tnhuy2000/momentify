import { Controller, Get, Header, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { MediaUploadDevGuard } from '../guards/media-upload-dev.guard';
import { MediaQuotaService } from '../services/media-quota.service';

type AuthenticatedRequest = { user?: { id?: string } };

// Unique static path, avoids collision with /media/:id.
@Controller('media-quota')
@UseGuards(MediaUploadDevGuard, AuthGuard('jwt'))
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class MediaQuotaController {
  constructor(private readonly quota: MediaQuotaService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  usage(@Req() req: AuthenticatedRequest) {
    return this.quota.getUsage(req.user?.id ?? '');
  }
}
