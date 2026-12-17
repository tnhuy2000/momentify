import { Controller, Get, Param, Query } from '@nestjs/common';

import { PublicThemesService } from './public-themes.service';

import { QueryThemesDto } from './dto/query-theme.dto';

@Controller('themes')
export class PublicThemesController {
  constructor(private readonly publicThemesService: PublicThemesService) {}

  // ============================================================
  // GET PUBLIC THEMES
  // ============================================================

  @Get()
  findAll(@Query() query: QueryThemesDto) {
    return this.publicThemesService.findAll(query);
  }

  // ============================================================
  // GET PUBLIC THEME PREVIEW
  // ============================================================

  @Get(':slug/preview')
  getPreview(@Param('slug') slug: string) {
    return this.publicThemesService.getPreviewBySlug(slug);
  }

  // ============================================================
  // GET PUBLIC THEME DETAIL
  // ============================================================

  @Get(':slug')
  findOne(@Param('slug') slug: string) {
    return this.publicThemesService.findOneBySlug(slug);
  }
}
