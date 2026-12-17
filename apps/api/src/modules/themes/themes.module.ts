import { Module } from '@nestjs/common';

import { ThemesController } from './themes.controller';
import { ThemesService } from './themes.service';

import { ThemeVersionsController } from './theme-versions.controller';
import { ThemeVersionsService } from './theme-versions.service';

import { ThemePublicationController } from './theme-publication.controller';
import { ThemePublicationService } from './theme-publication.service';

import { PublicThemesController } from './public-themes.controller';
import { PublicThemesService } from './public-themes.service';

@Module({
  controllers: [
    ThemesController,
    ThemeVersionsController,
    ThemePublicationController,

    // Public controller phải đăng ký sau
    // các controller quản trị.
    PublicThemesController,
  ],

  providers: [
    ThemesService,
    ThemeVersionsService,
    ThemePublicationService,
    PublicThemesService,
  ],

  exports: [
    ThemesService,
    ThemeVersionsService,
    ThemePublicationService,
    PublicThemesService,
  ],
})
export class ThemesModule {}
