import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Put,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { MediaUploadDevGuard } from '../guards/media-upload-dev.guard';
import { ProjectMediaService } from '../services/project-media.service';
import { ReplaceProjectMediaDto } from '../dto/replace-project-media.dto';

type AuthenticatedRequest = { user?: { id?: string } };

@Controller('projects/:projectId/media')
@UseGuards(MediaUploadDevGuard, AuthGuard('jwt'))
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class ProjectMediaController {
  constructor(private readonly service: ProjectMediaService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @Req() req: AuthenticatedRequest,
    @Param('projectId') projectId: string,
  ) {
    return this.service.list(req.user?.id ?? '', projectId);
  }

  @Put()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  replace(
    @Req() req: AuthenticatedRequest,
    @Param('projectId') projectId: string,
    @Body() dto: ReplaceProjectMediaDto,
  ) {
    return this.service.replace(req.user?.id ?? '', projectId, dto.mediaIds);
  }
}
