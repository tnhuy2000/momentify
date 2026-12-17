import { Module } from '@nestjs/common';

import { ThemesController } from './themes.controller';
import { ThemesService } from './themes.service';

import { ThemeVersionsController } from './theme-versions.controller';
import { ThemeVersionsService } from './theme-versions.service';

@Module({
  controllers: [ThemesController, ThemeVersionsController],

  providers: [ThemesService, ThemeVersionsService],

  exports: [ThemesService, ThemeVersionsService],
})
export class ThemesModule {}
