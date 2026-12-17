import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { ProjectsService } from './projects.service';
import { ProjectPublicationService } from './project-publication.service';
import { ProjectSlugService } from './project-slug.service';
import { ProjectLifecycleService } from './project-lifecycle.service';

import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { QueryProjectsDto } from './dto/query-projects.dto';
import { ProjectSlugDto } from './dto/project-slug.dto';

import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';

type AuthenticatedRequest = {
  user: AuthenticatedUser;
};

@Controller('projects')
@UseGuards(JwtAuthGuard)
export class ProjectsController {
  constructor(
    private readonly projectsService: ProjectsService,
    private readonly projectPublicationService: ProjectPublicationService,
    private readonly projectSlugService: ProjectSlugService,
    private readonly projectLifecycleService: ProjectLifecycleService,
  ) {}

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateProjectDto) {
    return this.projectsService.create(req.user.id, dto);
  }

  @Get('me')
  findAllMine(
    @Req() req: AuthenticatedRequest,
    @Query() query: QueryProjectsDto,
  ) {
    return this.projectsService.findAllMine(req.user.id, query);
  }

  @Get(':id')
  findOne(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.projectsService.findOne(req.user.id, id);
  }

  @Patch(':id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateProjectDto,
  ) {
    return this.projectsService.update(req.user.id, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.projectsService.remove(req.user.id, id);
  }

  // ============================================================
  // PROJECT PUBLICATION MANAGEMENT
  // ============================================================

  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  publish(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.projectPublicationService.publish(request.user.id, id);
  }

  @Post(':id/unpublish')
  @HttpCode(HttpStatus.OK)
  unpublish(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.projectPublicationService.unpublish(request.user.id, id);
  }
  // ========================================
  // PROJECT SLUG & PUBLIC URL
  // ========================================

  @Throttle({
    default: {
      limit: 30,
      ttl: 60_000,
    },
  })
  @Get(':id/slug/check')
  checkSlug(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Query() dto: ProjectSlugDto,
  ) {
    return this.projectSlugService.checkAvailability(
      request.user.id,
      id,
      dto.slug,
    );
  }

  @Patch(':id/slug')
  updateSlug(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: ProjectSlugDto,
  ) {
    return this.projectSlugService.updateSlug(request.user.id, id, dto.slug);
  }

  @Get(':id/public-url')
  getPublicUrl(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.projectSlugService.getPublicUrl(request.user.id, id);
  }

  // ========================================
  // PROJECT LIFECYCLE MANAGEMENT
  // ========================================

  @Get(':id/lifecycle')
  getLifecycle(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.projectLifecycleService.getLifecycle(request.user.id, id);
  }

  @Throttle({
    default: {
      limit: 10,
      ttl: 60_000,
    },
  })
  @Post(':id/renew')
  @HttpCode(HttpStatus.OK)
  renew(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.projectLifecycleService.renew(request.user.id, id);
  }
}
