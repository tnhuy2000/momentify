import { Controller, Get, Param, Query } from '@nestjs/common';

import { Throttle } from '@nestjs/throttler';

import { PublicThemesService } from './public-themes.service';

import { QueryThemesDto } from './dto/query-theme.dto';

@Controller('themes')
export class PublicThemesController {
  constructor(private readonly publicThemesService: PublicThemesService) {}

  @Get()
  @Throttle({
    default: {
      limit: 60,
      ttl: 60000,
    },
  })
  findAll(@Query() query: QueryThemesDto) {
    return this.publicThemesService.findAll(query);
  }

  @Get(':slug/preview')
  @Throttle({
    default: {
      limit: 60,
      ttl: 60000,
    },
  })
  getPreview(@Param('slug') slug: string) {
    return this.publicThemesService.getPreviewBySlug(slug);
  }

  @Get(':slug')
  @Throttle({
    default: {
      limit: 120,
      ttl: 60000,
    },
  })
  findOne(@Param('slug') slug: string) {
    return this.publicThemesService.findOneBySlug(slug);
  }
}
