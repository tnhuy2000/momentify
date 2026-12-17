import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';

import { UserRole } from '@prisma/client';

import { ThemeVersionsService } from './theme-versions.service';

import { CreateThemeVersionDto } from './dto/create-theme-version.dto';
import { UpdateThemeVersionDto } from './dto/update-theme-version.dto';

import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';

@Controller('themes/:themeId/versions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.CONTENT_MANAGER)
export class ThemeVersionsController {
  constructor(private readonly themeVersionsService: ThemeVersionsService) {}

  // ============================================================
  // CREATE VERSION
  // ============================================================

  @Post()
  create(
    @Param('themeId') themeId: string,
    @Body() dto: CreateThemeVersionDto,
  ) {
    return this.themeVersionsService.create(themeId, dto);
  }

  // ============================================================
  // GET ALL VERSIONS
  // ============================================================

  @Get()
  findAll(@Param('themeId') themeId: string) {
    return this.themeVersionsService.findAll(themeId);
  }

  // ============================================================
  // GET VERSION DETAIL
  // ============================================================

  @Get(':versionId')
  findOne(
    @Param('themeId') themeId: string,
    @Param('versionId') versionId: string,
  ) {
    return this.themeVersionsService.findOne(themeId, versionId);
  }

  // ============================================================
  // UPDATE VERSION
  // ============================================================

  @Patch(':versionId')
  update(
    @Param('themeId') themeId: string,
    @Param('versionId') versionId: string,
    @Body() dto: UpdateThemeVersionDto,
  ) {
    return this.themeVersionsService.update(themeId, versionId, dto);
  }

  // ============================================================
  // DELETE VERSION
  // ============================================================

  @Delete(':versionId')
  remove(
    @Param('themeId') themeId: string,
    @Param('versionId') versionId: string,
  ) {
    return this.themeVersionsService.remove(themeId, versionId);
  }
}
