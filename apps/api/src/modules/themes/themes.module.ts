import { Module } from '@nestjs/common';

import { ThemesController } from './themes.controller';
import { ThemesService } from './themes.service';

import { ThemeVersionsController } from './theme-versions.controller';
import { ThemeVersionsService } from './theme-versions.service';

import { ThemePublicationController } from './theme-publication.controller';
import { ThemePublicationService } from './theme-publication.service';

@Module({
  controllers: [
    ThemesController,
    ThemeVersionsController,
    ThemePublicationController,
  ],

  providers: [ThemesService, ThemeVersionsService, ThemePublicationService],

  exports: [ThemesService, ThemeVersionsService, ThemePublicationService],
})
export class ThemesModule {}
