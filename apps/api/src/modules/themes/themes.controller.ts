import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';

import { UserRole } from '@prisma/client';

import { ThemesService } from './themes.service';

import { CreateThemeDto } from './dto/create-theme.dto';
import { UpdateThemeDto } from './dto/update-theme.dto';
import { QueryAdminThemesDto } from './dto/query-admin-themes.dto';

import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';

@Controller('themes')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ThemesController {
  constructor(private readonly themesService: ThemesService) {}

  // POST /themes
  @Post()
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.CONTENT_MANAGER)
  create(@Body() dto: CreateThemeDto) {
    return this.themesService.create(dto);
  }

  // GET /themes/admin
  @Get('admin')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.CONTENT_MANAGER)
  findAllAdmin(@Query() query: QueryAdminThemesDto) {
    return this.themesService.findAllAdmin(query);
  }

  // GET /themes/admin/:id
  @Get('admin/:id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.CONTENT_MANAGER)
  findOneAdmin(@Param('id') id: string) {
    return this.themesService.findOneAdmin(id);
  }

  // PATCH /themes/:id
  @Patch(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.CONTENT_MANAGER)
  update(@Param('id') id: string, @Body() dto: UpdateThemeDto) {
    return this.themesService.update(id, dto);
  }

  // DELETE /themes/:id
  @Delete(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  remove(@Param('id') id: string) {
    return this.themesService.remove(id);
  }
}
