import {
  Controller,
  Post,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';

import { UserRole } from '@prisma/client';

import { ThemePublicationService } from './theme-publication.service';

import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';

@Controller('themes/:themeId')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.CONTENT_MANAGER)
export class ThemePublicationController {
  constructor(private readonly publicationService: ThemePublicationService) {}

  // ============================================================
  // PUBLISH VERSION
  // ============================================================

  @Post('versions/:versionId/publish')
  @HttpCode(HttpStatus.OK)
  publishVersion(
    @Param('themeId') themeId: string,
    @Param('versionId') versionId: string,
  ) {
    return this.publicationService.publishVersion(themeId, versionId);
  }

  // ============================================================
  // ACTIVATE VERSION
  // ============================================================

  @Post('versions/:versionId/activate')
  @HttpCode(HttpStatus.OK)
  activateVersion(
    @Param('themeId') themeId: string,
    @Param('versionId') versionId: string,
  ) {
    return this.publicationService.activateVersion(themeId, versionId);
  }

  // ============================================================
  // PUBLISH THEME
  // ============================================================

  @Post('publish')
  @HttpCode(HttpStatus.OK)
  publishTheme(@Param('themeId') themeId: string) {
    return this.publicationService.publishTheme(themeId);
  }

  // ============================================================
  // UNPUBLISH THEME
  // ============================================================

  @Post('unpublish')
  @HttpCode(HttpStatus.OK)
  unpublishTheme(@Param('themeId') themeId: string) {
    return this.publicationService.unpublishTheme(themeId);
  }

  // ============================================================
  // ARCHIVE THEME
  // ============================================================

  @Post('archive')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  archiveTheme(@Param('themeId') themeId: string) {
    return this.publicationService.archiveTheme(themeId);
  }
}
